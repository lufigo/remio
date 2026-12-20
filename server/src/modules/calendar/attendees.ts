import { and, eq, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { eventAlarms, eventAttendees, events, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import { calendarRole } from "../sync/engine.js";
import { hiddenFrom } from "./privacy.js";

/**
 * Attendees from remio (D-091, stage 2). One event: the organizer's calendar holds it and an `event_attendee`
 * row per invited user. The attendee is not a member of that calendar; the invitation alone lets them pull the
 * event (and its overrides) with its real calendar_id, answer, keep their own reminders, and change the event
 * only when the organizer allowed it (`attendees_can_edit`). The client shows it in `display_calendar_id`.
 */

/** The master an attendee change is about: the event itself, the series of an override, the event of an alarm. */
export async function inviteTarget(tx: any, entity: string, existing: any, parsed: Record<string, any>): Promise<string | null> {
  if (entity === "event") return existing ? existing.seriesId ?? existing.id : parsed.series_id ?? null;
  if (entity === "event_alarm") {
    const id = existing?.eventId ?? parsed.event_id;
    if (!id) return null;
    const [e] = await tx.select({ id: events.id, seriesId: events.seriesId }).from(events).where(eq(events.id, id));
    return e ? e.seriesId ?? e.id : null;
  }
  return null;
}

/** The user's live invitation to a master event in the given calendar, with whether attendees may edit it. */
export async function attendeeOf(tx: any, eventId: string, userId: string, calendarId: string) {
  const [r] = await tx.select({ canEdit: events.attendeesEdit }).from(eventAttendees)
    .innerJoin(events, eq(events.id, eventAttendees.eventId))
    .where(and(
      eq(eventAttendees.eventId, eventId), eq(eventAttendees.userId, userId), isNull(eventAttendees.deletedAt),
      eq(events.calendarId, calendarId), isNull(events.deletedAt),
    ));
  return r as { canEdit: boolean } | undefined;
}

/** Sends a master and its overrides again (new seq), e.g. to a new attendee who has not seen them. */
export async function bumpInvitedEvent(tx: any, eventId: string) {
  await tx.execute(sql`update events set seq = nextval('change_seq') where id = ${eventId} or series_id = ${eventId}`);
}

/** Masters the user is invited to (live invitations), as SQL for `in (…)`. */
export const myInvitations = (userId: string) =>
  sql`select event_id from event_attendees where user_id = ${userId} and deleted_at is null`;

/**
 * Account deletion (D-096): events with attendees in calendars that go with the account stay with every attendee
 * as their own copy, in the calendar they chose, else their first own local calendar. Their reminders move along.
 * Runs inside the deletion's transaction, before the calendars are deleted.
 */
export async function copyForAttendees(tx: any, calendarIds: string[]): Promise<string[]> {
  const touched = new Set<string>();
  if (!calendarIds.length) return [];
  const ids = sql.join(calendarIds.map((c) => sql`${c}::uuid`), sql`, `);
  const invites = (await tx.execute(sql`select a.event_id, a.user_id, a.display_calendar_id from event_attendees a
    join events e on e.id = a.event_id where a.calendar_id in (${ids}) and a.deleted_at is null and e.deleted_at is null`)).rows as
    { event_id: string; user_id: string; display_calendar_id: string | null }[];
  const s = serverHlc();
  for (const inv of invites) {
    const [target] = (await tx.execute(sql`select c.id from calendars c join calendar_members m on m.calendar_id = c.id
      where m.user_id = ${inv.user_id} and m.deleted_at is null and m.role in ('owner', 'write') and c.deleted_at is null and c.kind = 'local'
        and c.id not in (${ids})
      order by (c.id = ${inv.display_calendar_id}) desc, (m.role = 'owner') desc, m.position, c.id limit 1`)).rows as { id: string }[];
    // the original goes without a tombstone: the attendee's clients forget everything they had of that calendar
    await tx.execute(sql`insert into calendar_removals (id, calendar_id, user_id)
      select ${randomUUID()}, e.calendar_id, ${inv.user_id}::uuid from events e where e.id = ${inv.event_id}
      and not exists (select 1 from calendar_removals r where r.calendar_id = e.calendar_id and r.user_id = ${inv.user_id})`);
    if (!target) continue; // nowhere to keep it: the attendee has no calendar they can write to
    touched.add(target.id);
    const rows = await tx.select().from(events)
      .where(and(sql`(${events.id} = ${inv.event_id} or ${events.seriesId} = ${inv.event_id})`, isNull(events.deletedAt)));
    const uid = rows.find((r: any) => r.id === inv.event_id)?.uid;
    // the attendee already has the event (imported, say): that copy is theirs already
    const [dup] = (await tx.execute(sql`select 1 from events where calendar_id = ${target.id} and uid = ${uid} and deleted_at is null limit 1`)).rows;
    if (!uid || dup) continue;
    const newIds = new Map<string, string>(rows.map((r: any) => [r.id, randomUUID()]));
    for (const r of [...rows].sort((a: any, b: any) => Number(!!a.seriesId) - Number(!!b.seriesId))) {
      const { id, seq: _seq, calendarId: _c, createdBy: _b, seriesId, splitFrom: _sf, importId: _i, hlc, createdAt: _ca, updatedAt: _ua, ...rest } = r;
      const fresh = Object.fromEntries(Object.keys(hlc ?? {}).map((k) => [k, s]));
      delete (fresh as any).split_from;
      await tx.insert(events).values({
        ...rest, id: newIds.get(id)!, calendarId: target.id, createdBy: inv.user_id, seriesId: seriesId ? newIds.get(seriesId) ?? null : null,
        splitFrom: null, attendeesEdit: false, deletedHlc: null, restoredHlc: null, hlc: { ...fresh, attendees_can_edit: s },
      });
      await tx.update(eventAlarms).set({ calendarId: target.id, eventId: newIds.get(id)!, seq: sql`nextval('change_seq')`, updatedAt: new Date() })
        .where(and(eq(eventAlarms.eventId, id), eq(eventAlarms.userId, inv.user_id)));
    }
  }
  return [...touched];
}

export function attendeeRoutes(app: FastifyInstance, o: { db: Db; authenticate: any }) {
  const { db } = o;
  const params = z.object({ calendarId: z.string().uuid(), eventId: z.string().uuid() });

  /** Who is invited, with names: for members who see the event's content and for its attendees. */
  app.get("/calendars/:calendarId/events/:eventId/attendees", { preHandler: o.authenticate }, async (req) => {
    const { calendarId, eventId } = params.parse(req.params);
    const me = req.auth.userId;
    const [ev] = await db.select().from(events).where(and(eq(events.id, eventId), eq(events.calendarId, calendarId), isNull(events.deletedAt)));
    if (!ev) throw new ApiError(404, "not_found");
    const masterId = ev.seriesId ?? ev.id;
    const master = ev.seriesId ? (await db.select().from(events).where(eq(events.id, ev.seriesId)))[0] : ev;
    const role = await calendarRole(db, calendarId, me);
    const invited = !!(await attendeeOf(db, masterId, me, calendarId));
    if (!invited && (!role || role === "busy" || hiddenFrom(ev, ev.seriesId ? master : null, me, role))) throw new ApiError(404, "not_found");
    const rows = await db.select({ user_id: eventAttendees.userId, response: eventAttendees.response, display_name: users.displayName })
      .from(eventAttendees).innerJoin(users, eq(users.id, eventAttendees.userId))
      .where(and(eq(eventAttendees.eventId, masterId), isNull(eventAttendees.deletedAt)))
      .orderBy(users.displayName, eventAttendees.userId);
    const [org] = await db.select({ user_id: users.id, display_name: users.displayName }).from(users).where(eq(users.id, master!.createdBy));
    return { organizer: org ?? null, can_edit: master!.attendeesEdit, attendees: rows };
  });
}

