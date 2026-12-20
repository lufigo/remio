import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendarNotices, eventAttendees, events } from "../../db/schema.js";
import { calCore } from "../../lib/cal-core.js";
import type { Notifier } from "../sync/notifier.js";

/** A change in the next 24 hours is sent soon; a burst (a drag, an import) still collapses into one push. */
export const SOON_WINDOW_MS = 24 * 3600_000;
export const SOON_DELAY_MS = 60_000;
/** Other changes wait this long, collecting the ones that follow (D-095). */
export const DIGEST_DELAY_MS = 3600_000;

type EventRow = typeof events.$inferSelect;
export type NoticeEvent = { id: string; before?: Partial<EventRow>; after?: Partial<EventRow> };

/** Whether the event, as stored in this state, has time in [now, now + 24 h). */
export function isSoon(e: Partial<EventRow> | undefined, now: number): boolean {
  if (!e?.startUtc || e.deletedAt) return false;
  const from = now, to = now + SOON_WINDOW_MS;
  if (e.startUtc.getTime() >= to) return false;
  if (e.endUtc && e.endUtc.getTime() <= from) return false;
  if (!e.rrule || e.recurrenceId) return true; // one occurrence, or a series with a range: the overlap is enough
  try {
    const r = calCore.expand({
      series: { start: e.start!, start_tz: e.startTz ?? null, end: e.end ?? e.start!, end_tz: e.endTz ?? null, rrule: e.rrule, rdates: e.rdates ?? [], exdates: e.exdates ?? [] },
      from: new Date(from).toISOString(), to: new Date(to).toISOString(), viewer_tz: "UTC", limit: 1,
    });
    return r.occurrences.length > 0;
  } catch {
    return true; // better a push too soon than a change missed
  }
}

/**
 * Queues a notice for every other member who turned notices on for the calendar. Runs in the writing transaction,
 * so a rolled back change queues nothing. A second change of the same event only brings the notice forward.
 */
export async function queueNotices(tx: Pick<Db, "select" | "insert">, o: { calendarId: string; actorId: string; events: NoticeEvent[]; now?: number }) {
  if (!o.events.length) return;
  const now = o.now ?? Date.now();
  const members = await tx.select({ u: calendarMembers.userId }).from(calendarMembers).where(and(
    eq(calendarMembers.calendarId, o.calendarId), isNull(calendarMembers.deletedAt),
    eq(calendarMembers.notifyChanges, true), ne(calendarMembers.userId, o.actorId),
  ));
  // attendees (D-091) who have not declined are always told about changes of the event they are invited to
  const masters = [...new Set(o.events.map((e) => (e.after?.seriesId ?? e.before?.seriesId) || e.id))];
  const attendees = await tx.select({ u: eventAttendees.userId, e: eventAttendees.eventId }).from(eventAttendees).where(and(
    inArray(eventAttendees.eventId, masters), isNull(eventAttendees.deletedAt),
    ne(eventAttendees.response, "declined"), ne(eventAttendees.userId, o.actorId),
  ));
  if (!members.length && !attendees.length) return;
  const rows = o.events.flatMap((e) => {
    const dueAt = new Date(now + (isSoon(e.before, now) || isSoon(e.after, now) ? SOON_DELAY_MS : DIGEST_DELAY_MS));
    const master = (e.after?.seriesId ?? e.before?.seriesId) || e.id;
    const who = new Set([...members.map((m) => m.u), ...attendees.filter((a) => a.e === master).map((a) => a.u)]);
    return [...who].map((u) => ({ userId: u, eventId: e.id, calendarId: o.calendarId, dueAt }));
  });
  for (let i = 0; i < rows.length; i += 1000) {
    await tx.insert(calendarNotices).values(rows.slice(i, i + 1000))
      .onConflictDoUpdate({ target: [calendarNotices.userId, calendarNotices.eventId], set: { dueAt: sql`least(${calendarNotices.dueAt}, excluded.due_at)` } });
  }
}

/**
 * Takes everything queued for each member with a due notice, so changes waiting for the digest go out with the
 * urgent one. Returns the number of changed events per member who still has notices on in that calendar.
 */
export async function takeDueNotices(db: Db, now = Date.now()): Promise<Map<string, number>> {
  const taken = await db.transaction(async (tx) => {
    const r = await tx.execute(sql`
      delete from calendar_notices n
      where n.user_id in (select user_id from calendar_notices where due_at <= ${new Date(now)})
      returning n.user_id, n.event_id, n.calendar_id`);
    return r.rows as { user_id: string; event_id: string; calendar_id: string }[];
  });
  const out = new Map<string, number>();
  if (!taken.length) return out;
  // the member may have turned notices off or left since the change
  const on = await db.select({ u: calendarMembers.userId, c: calendarMembers.calendarId }).from(calendarMembers).where(and(
    inArray(calendarMembers.userId, [...new Set(taken.map((t) => t.user_id))]), isNull(calendarMembers.deletedAt), eq(calendarMembers.notifyChanges, true),
  ));
  const keep = new Set(on.map((m) => `${m.u}/${m.c}`));
  // attendees still invited to the event (or its series), and not declined
  const att = (await db.execute(sql`select a.user_id, e.id as event_id from event_attendees a join events e on e.id = a.event_id or e.series_id = a.event_id
    where a.deleted_at is null and a.response <> 'declined' and e.id in (${sql.join(taken.map((t) => sql`${t.event_id}::uuid`), sql`, `)})`)).rows as
    { user_id: string; event_id: string }[];
  for (const a of att) keep.add(`${a.user_id}/e/${a.event_id}`);
  for (const t of taken) {
    if (keep.has(`${t.user_id}/${t.calendar_id}`) || keep.has(`${t.user_id}/e/${t.event_id}`)) out.set(t.user_id, (out.get(t.user_id) ?? 0) + 1);
  }
  return out;
}

/** The calendar-notices job: one generic push per member with due notices. */
export async function sendCalendarNotices(db: Db, notifier: Pick<Notifier, "calendarChanged">, now = Date.now()) {
  for (const [userId, n] of await takeDueNotices(db, now)) await notifier.calendarChanged(userId, n);
}
