import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/index.js";
import { attachments, calendarMembers, calendarRemovals, calendars, eventAlarms, eventAttendees, eventGuests, events, links, listMembers, listRemovals, lists, syncChanges, syncState, tags, tasks } from "../../db/schema.js";
import { CalCoreError, calCore } from "../../lib/cal-core.js";
import { queueNotices } from "../calendar/notices.js";
import { effectiveCreator, hiddenFrom } from "../calendar/privacy.js";
import { cleanRaw } from "../calendar/raw.js";
import { bumpLinksOf, endContainers, endExists, endVisible, noteExists, seesNote, seesBoth, type LinkEnds } from "../links/access.js";
import { ApiError } from "../../lib/errors.js";
import type { Exec } from "../notes/access.js";
import { MAX_FUTURE_MS, cmpHlc, parseHlc, serverHlc } from "../../lib/hlc.js";
import { attendeeOf, bumpInvitedEvent, inviteTarget } from "../calendar/attendees.js";
import { markCalDavChange } from "../calendar/caldav/sync.js";
import { DAILY_MAX, GUESTS_MAX, imipAvailable, imipChange, mailsOf, queueCalendarChange, queueEventChange, queueInvite, queueRemoved } from "../calendar/imip.js";
import { ENTITIES, type Module, type Spec, toRecord } from "./entities.js";

/** `list_id` is the id of the container: the list, or the calendar of a calendar entity (sent as calendar_id). */
export type Change = {
  change_id: string; entity: string; id: string; list_id: string;
  fields: Record<string, { v?: unknown; hlc: string }>; deleted?: string | null; restored?: string | null;
};
export type Result = {
  change_id: string; status: "applied" | "partial" | "rejected";
  lost_fields?: string[]; error?: { code: string; message: string };
};
type Auth = { userId: string; deviceId: string };
export type Effects = {
  lists: Set<string>; calendars?: Set<string>; assigned: { userId: string; listId: string }[];
  users?: Set<string>; invited?: string[]; // attendees (D-091): told to sync, and a new one is told about the invitation
};
export type Ctx = { maxAttachmentBytes: number; now?: number; effects?: Effects };
type Fx = {
  changed?: boolean; assigned?: { userId: string; listId: string }; ends?: { lists: string[]; calendars: string[] };
  users?: string[]; invited?: string;
};

class Reject extends Error {
  constructor(public code: string, message = code) { super(message); }
}
const rejected = (id: string, e: Reject): Result => ({ change_id: id, status: "rejected", error: { code: e.code, message: e.message } });
const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
const pgCode = (e: any) => e?.cause?.code ?? e?.code;

export type CalendarRole = "owner" | "write" | "read" | "busy";
export const calendarRole = async (tx: any, calendarId: string, userId: string) => {
  const [r] = await tx.select({ role: calendarMembers.role }).from(calendarMembers)
    .where(and(eq(calendarMembers.calendarId, calendarId), eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)));
  return r?.role as CalendarRole | undefined;
};
const roleIn = (tx: any, spec: Spec, id: string, userId: string): Promise<string | undefined> =>
  spec.container === "calendar" ? calendarRole(tx, id, userId) : memberRole(tx, id, userId);

export const memberRole = async (tx: any, listId: string, userId: string) => {
  const [r] = await tx.select({ role: listMembers.role }).from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
  return r?.role as "owner" | "member" | undefined;
};

/**
 * Applies one change atomically and idempotently (by change_id).
 * Every transaction that assigns `seq` takes the same advisory lock, so seq order equals commit order
 * and a pull cursor can never skip a row that commits late. Stage 4 writers must take it too.
 */
export async function pushChange(db: Db, auth: Auth, ch: Change, ctx: Ctx): Promise<Result> {
  const now = ctx.now ?? Date.now();
  const fx: Fx = {}; // collected inside the transaction, published only after it committed
  try {
    const out = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const [prior] = await tx.select().from(syncChanges).where(eq(syncChanges.changeId, ch.change_id));
      if (prior) {
        if (prior.deviceId !== auth.deviceId) throw new Reject("conflict", "change_id already used");
        return prior.result as Result;
      }
      const result = await apply(tx, auth, ch, ctx, now, fx);
      await tx.insert(syncChanges).values({ changeId: ch.change_id, deviceId: auth.deviceId, result });
      return result;
    });
    publish(ch, fx, ctx);
    return out;
  } catch (e: any) {
    let rej: Reject;
    if (e instanceof Reject) rej = e;
    else if (pgCode(e) === "23505") rej = new Reject(ch.entity === "completion" ? "duplicate" : "conflict", "unique constraint");
    else throw e; // unexpected: 500, the client retries the whole batch
    const result = rejected(ch.change_id, rej);
    await db.insert(syncChanges).values({ changeId: ch.change_id, deviceId: auth.deviceId, result }).onConflictDoNothing();
    return result;
  }
}

/** What a committed change makes others do: collected into ctx.effects, sent by the caller (push route, CalDAV). */
function publish(ch: Change, fx: Fx, ctx: Ctx) {
  if (!fx.changed || !ctx.effects) return;
  const container = ENTITIES[ch.entity]?.container;
  if (container === "calendar") (ctx.effects.calendars ??= new Set()).add(ch.list_id);
  else if (container === "list") ctx.effects.lists.add(ch.list_id);
  for (const l of fx.ends?.lists ?? []) ctx.effects.lists.add(l);
  for (const c of fx.ends?.calendars ?? []) (ctx.effects.calendars ??= new Set()).add(c);
  if (fx.assigned) ctx.effects.assigned.push(fx.assigned);
  for (const u of fx.users ?? []) (ctx.effects.users ??= new Set()).add(u);
  if (fx.invited) (ctx.effects.invited ??= []).push(fx.invited);
}

/** A rejected change of pushAtomic: nothing of the batch was written. */
export class PushRejected extends Error {
  constructor(public code: string, message = code) { super(message); }
}

/**
 * Several changes as one transaction, for writers that are not a device's sync queue (the CalDAV server, D-105).
 * `build` runs under the sync lock, so what it reads (current rows, ETags) cannot change before the changes apply;
 * it returns the changes, which then go through the same checks as a push. The first rejection undoes all of them
 * and throws PushRejected. No change_id is recorded: a retry builds the batch again from the current state.
 */
export async function pushAtomic(db: Db, auth: Auth, build: (tx: any) => Promise<Change[]>, ctx: Ctx): Promise<Result[]> {
  const now = ctx.now ?? Date.now();
  const done: { ch: Change; fx: Fx }[] = [];
  let results: Result[];
  try {
    results = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const out: Result[] = [];
      for (const ch of await build(tx)) {
        const fx: Fx = {};
        out.push(await apply(tx, auth, ch, ctx, now, fx));
        done.push({ ch, fx });
      }
      return out;
    });
  } catch (e: any) {
    if (e instanceof Reject) throw new PushRejected(e.code, e.message);
    if (pgCode(e) === "23505") throw new PushRejected("conflict", "unique constraint");
    throw e;
  }
  for (const { ch, fx } of done) publish(ch, fx, ctx);
  return results;
}

async function apply(tx: any, auth: Auth, ch: Change, ctx: Ctx, now: number, fx: Fx): Promise<Result> {
  const spec = ENTITIES[ch.entity];
  if (!spec || (spec.readOnly && !spec.selfRow)) throw new Reject("unsupported_entity");
  const isLink = spec.container === "none";
  const isContainer = spec.listCol === "id" && !isLink;
  if (isContainer && ch.id !== ch.list_id) throw new Reject("validation", `${ch.entity} id must equal its container id`);

  if (ch.deleted && ch.restored) throw new Reject("validation", "a change cannot delete and restore");
  const names = Object.keys(ch.fields);
  if (names.length > 40) throw new Reject("validation", "too many fields");
  for (const h of [...names.map((n) => ch.fields[n]!.hlc), ...(ch.deleted ? [ch.deleted] : []), ...(ch.restored ? [ch.restored] : [])]) {
    const p = parseHlc(h);
    if (!p) throw new Reject("validation", "invalid hlc");
    if (p.wall > now + MAX_FUTURE_MS) throw new Reject("hlc_too_far_ahead");
  }
  const parsed: Record<string, any> = {};
  for (const n of names) {
    const fld = spec.fields[n];
    if (!fld) throw new Reject("validation", `unknown field ${n}`);
    if (fld.serverOnly) throw new Reject("validation", `${n} is read-only`);
    const r = fld.schema.safeParse(ch.fields[n]!.v);
    if (!r.success) throw new Reject("validation", `invalid value for ${n}`);
    parsed[n] = r.data;
  }

  const [existing] = await tx.select().from(spec.table).where(eq(spec.table.id, ch.id)).for("update");
  if (existing && existing[spec.listCol] !== ch.list_id) throw new Reject("forbidden");
  let role = isLink ? await linkRole(tx, ch, existing, parsed, auth.userId) : await roleIn(tx, spec, ch.list_id, auth.userId);
  // an attendee (D-091) reaches the event through their invitation, not through the calendar
  let invite: { canEdit: boolean } | undefined;
  if (ch.entity === "event_attendee" && existing && existing.userId === auth.userId) role = "attendee";
  else if (role !== "owner" && role !== "write" && ["event", "event_alarm"].includes(ch.entity)) {
    const target = await inviteTarget(tx, ch.entity, existing, parsed);
    invite = target ? await attendeeOf(tx, target, auth.userId, ch.list_id) : undefined;
    if (invite) role = "attendee";
  }
  if (!role && !(isContainer && !existing)) throw new Reject("forbidden");
  if (spec.selfRow) {
    // only the member themself, only their own row, only personal fields (membership changes use the members API)
    if (!existing || existing.userId !== auth.userId || ch.deleted || ch.restored) throw new Reject("forbidden");
  }
  if (spec.personal && existing && existing[spec.ownerCol!] !== auth.userId) throw new Reject("forbidden");
  if (spec.container === "calendar") {
    const seriesId = existing?.seriesId ?? (ch.entity === "event" ? parsed.series_id : null);
    const master = seriesId ? (await tx.select().from(events).where(eq(events.id, seriesId)))[0] : undefined;
    checkCalendarRole(ch, existing, parsed, master, role, auth, invite);
  }
  if ((ch.entity === "event_attendee" && role !== "attendee") || ch.entity === "event_guest") {
    // inviting to someone else's private event would show it: only those who see its content may invite
    const [e] = await tx.select().from(events).where(eq(events.id, existing?.eventId ?? parsed.event_id));
    if (e && hiddenFrom(e, null, auth.userId, role)) throw new Reject("forbidden");
  }
  if (ch.entity === "attachment" && parsed.size_bytes > ctx.maxAttachmentBytes) throw new Reject("too_large");
  let parentKind: string | undefined;
  if (!isContainer && !isLink) {
    const parent = spec.container === "calendar" ? calendars : lists;
    const [l] = await tx.select({ d: parent.deletedAt, ...(spec.container === "calendar" ? { kind: calendars.kind, owner: calendars.ownerId } : {}) })
      .from(parent).where(eq(parent.id, ch.list_id));
    if (!l || l.d) throw new Reject(spec.container === "calendar" ? "calendar_deleted" : "list_deleted");
    parentKind = (l as { kind?: string }).kind;
    // the events of a subscription come only from its file (D-093); a CalDAV calendar is edited here and written out,
    // but nobody is invited to its events; personal alarms are fine everywhere
    if (ch.entity === "event" && parentKind !== "local" && parentKind !== "caldav") throw new Reject("read_only_calendar");
    if ((ch.entity === "event_attendee" || ch.entity === "event_guest") && parentKind !== "local") throw new Reject("read_only_calendar");
    // a member's alarms and, in a CalDAV calendar, invitations are not kept in the original VEVENT (see cleanRaw)
    if (ch.entity === "event" && typeof parsed.raw_ical === "string") {
      const owner = (l as { owner?: string }).owner === auth.userId;
      parsed.raw_ical = cleanRaw(parsed.raw_ical, { alarms: owner, attendees: owner || parentKind !== "caldav" });
    }
  }
  if (!existing) {
    if ((ch.deleted || ch.restored) && !names.length) throw new Reject("not_found"); // e.g. already purged
    const missing = Object.entries(spec.fields).filter(([n, f]) => f.required && !(n in parsed)).map(([n]) => n);
    if (missing.length) throw new Reject("validation", `missing fields: ${missing.join(", ")}`);
  }
  await checkRefs(tx, ch, parsed, auth);

  const stored: Record<string, string> = existing?.hlc ?? {};
  const hlc = { ...stored };
  const set: Record<string, any> = {};
  const lost: string[] = [];
  for (const n of names) {
    const fld = spec.fields[n]!;
    if (existing && fld.immutable) {
      if (!same(existing[fld.col], parsed[n])) throw new Reject("immutable_field", n);
      continue;
    }
    const h = ch.fields[n]!.hlc;
    if (!stored[n] || cmpHlc(h, stored[n]) > 0) { set[fld.col] = parsed[n]; hlc[n] = h; } else lost.push(n);
  }
  // Trash (D-042): a delete and a restore are two last-write-wins registers, the record is in the trash while deleted > restored.
  // Edits keep applying per field either way; the purge after 30 days is what makes a delete final (D-015).
  if (ch.deleted || ch.restored) {
    if (spec.noDelete) throw new Reject("append_only");
    if (spec.ownerOnlyDelete && role !== "owner") throw new Reject("forbidden");
    let dh: string | null = existing?.deletedHlc ?? null, rh: string | null = existing?.restoredHlc ?? null;
    if (ch.deleted && (!dh || cmpHlc(ch.deleted, dh) > 0)) { dh = ch.deleted; set.deletedHlc = dh; }
    if (ch.restored && (!rh || cmpHlc(ch.restored, rh) > 0)) { rh = ch.restored; set.restoredHlc = rh; }
    const inTrash = !!dh && (!rh || cmpHlc(dh, rh) > 0);
    if (inTrash && !existing?.deletedAt) set.deletedAt = new Date(now);
    if (!inTrash && existing?.deletedAt) {
      await checkRestorable(tx, ch, existing);
      set.deletedAt = null;
    }
  }

  if (ch.entity === "event") eventBounds(existing, set);
  if (!existing || Object.keys(set).length) fx.changed = true;
  if (ch.entity === "task" && set.assigneeId && set.assigneeId !== existing?.assigneeId && set.assigneeId !== auth.userId) {
    fx.assigned = { userId: set.assigneeId, listId: ch.list_id };
  }
  if (!existing) {
    const extra: Record<string, unknown> = {};
    if (ch.entity === "attachment") {
      const k = randomUUID();
      extra.storageKey = `${k.slice(0, 2)}/${k}`; // server-generated, never from the client
      hlc.status = serverHlc(now);
    }
    if (isLink) hlc.created_by = serverHlc(now);
    if (ch.entity === "event_attendee" || ch.entity === "event_guest") { hlc.invited_by = serverHlc(now); hlc.response = serverHlc(now); }
    await tx.insert(spec.table).values({
      id: ch.id, ...set, ...extra, hlc,
      ...(spec.listCol !== "id" ? { [spec.listCol]: ch.list_id } : {}),
      ...(spec.ownerCol ? { [spec.ownerCol]: auth.userId } : {}),
    });
    if (ch.entity === "list") {
      const s = serverHlc(now);
      await tx.insert(listMembers).values({
        id: randomUUID(), listId: ch.id, userId: auth.userId, role: "owner", position: parsed.position,
        hlc: { user_id: s, role: s, position: s, joined_at: s },
      });
    }
    if (ch.entity === "calendar") {
      const s = serverHlc(now);
      await tx.insert(calendarMembers).values({
        id: randomUUID(), calendarId: ch.id, userId: auth.userId, role: "owner", position: parsed.position,
        hlc: { user_id: s, role: s, position: s, joined_at: s, hidden: s, color: s, default_alarms: s, notify_changes: s },
      });
    }
  } else if (Object.keys(set).length) {
    await tx.update(spec.table)
      .set({ ...set, hlc, seq: sql`nextval('change_seq')`, updatedAt: new Date(now) })
      .where(eq(spec.table.id, ch.id));
  }
  if (ch.entity === "event" && existing && "private" in set && !existing.seriesId) {
    // the overrides inherit the series' privacy: re-send them, and links to the series, in the new projection
    await tx.execute(sql`update events set seq = nextval('change_seq') where series_id = ${ch.id} and deleted_at is null`);
    await bumpLinksOf(tx, sql`select id from events where id = ${ch.id} or series_id = ${ch.id}`);
  }
  if (isLink && fx.changed) fx.ends = await endContainers(tx, existing ?? linkEnds(parsed));
  if (ch.entity === "event" && fx.changed && parentKind === "caldav") await markCalDavChange(tx, ch.list_id, existing?.uid ?? parsed.uid);
  if (ch.entity === "event_attendee" && fx.changed) {
    const row = { ...existing, ...set, userId: existing?.userId ?? parsed.user_id, eventId: existing?.eventId ?? parsed.event_id };
    const gone = "deletedAt" in set && set.deletedAt;
    const back = !existing || ("deletedAt" in set && set.deletedAt === null);
    if (back) {
      // the event and its overrides were written before the invitation: send them again, now to the attendee too
      await bumpInvitedEvent(tx, row.eventId);
      if (row.userId !== auth.userId) fx.invited = row.userId;
    }
    if (gone) {
      // the attendee's own reminders go with the invitation
      await tx.execute(sql`delete from event_alarms where user_id = ${row.userId}
        and event_id in (select id from events where id = ${row.eventId} or series_id = ${row.eventId})`);
    }
    fx.users = [row.userId];
  }
  if (ch.entity === "event_guest" && fx.changed) {
    // e-mail invitations (D-107): queued here, sent by the calendar-imip job after a quiet minute
    const back = !existing || ("deletedAt" in set && set.deletedAt === null);
    if (back) {
      if (!(await imipAvailable(tx))) throw new Reject("imip_disabled", "invitations by e-mail are off on this server");
      if ((await mailsOf(tx, existing?.invitedBy ?? auth.userId)) >= DAILY_MAX) throw new Reject("mail_limit", `at most ${DAILY_MAX} invitation e-mails a day`);
      await queueInvite(tx, ch.id);
    } else if ("deletedAt" in set && set.deletedAt) await queueRemoved(tx, ch.id);
  }
  if (ch.entity === "event" && fx.changed && parentKind === "local") {
    const method = imipChange(existing, set, !!(existing?.seriesId ?? parsed.series_id));
    if (method) await queueEventChange(tx, existing?.seriesId ?? parsed.series_id ?? ch.id, method);
  }
  if (ch.entity === "calendar" && existing && "deletedAt" in set) {
    await queueCalendarChange(tx, ch.id, set.deletedAt ? "CANCEL" : "REQUEST");
    // attendees who see an event only through their invitation learn from it that the calendar went (or came back)
    await tx.execute(sql`update events set seq = nextval('change_seq') where calendar_id = ${ch.id} and (id in (select event_id from event_attendees
      where calendar_id = ${ch.id} and deleted_at is null) or series_id in (select event_id from event_attendees where calendar_id = ${ch.id} and deleted_at is null))`);
  }
  if (ch.entity === "event" && fx.changed) {
    await queueNotices(tx, { calendarId: ch.list_id, actorId: auth.userId, now, events: [{ id: ch.id, before: existing, after: { ...existing, ...set } }] });
  }
  return lost.length ? { change_id: ch.change_id, status: "partial", lost_fields: lost } : { change_id: ch.change_id, status: "applied" };
}

const linkEnds = (p: Record<string, any>): LinkEnds =>
  ({ sourceType: p.source_type, sourceId: p.source_id, targetType: p.target_type, targetId: p.target_id });

/**
 * A link (D-101) belongs to nobody's list or calendar: whoever sees both ends may create, delete and restore it.
 * Returns a role-like marker, undefined when the user may not touch it.
 */
async function linkRole(tx: any, ch: Change, existing: any, parsed: Record<string, any>, userId: string) {
  let ends: LinkEnds;
  if (existing) ends = existing;
  else {
    const missing = ["source_type", "source_id", "target_type", "target_id", "kind"].filter((n) => !(n in parsed));
    if (missing.length) throw new Reject("validation", `missing fields: ${missing.join(", ")}`);
    ends = linkEnds(parsed);
    if (ends.sourceId === ends.targetId) throw new Reject("validation", "a link joins two different records");
    if (ends.sourceType === "note" && ends.targetType === "note") throw new Reject("validation", "mentions between notes stay in the note text");
  }
  return (await seesBoth(tx, userId, ends)) ? "member" : undefined;
}

/** A record leaving the trash must not dangle: its parents have to be alive, and the list too (checked for every change). */
async function checkRestorable(tx: any, ch: Change, row: any) {
  const live = async (table: any, id: string) => !!(await tx.select({ id: table.id }).from(table).where(and(eq(table.id, id), isNull(table.deletedAt))))[0];
  const bad = new Reject("validation", "restore the parent first");
  if (ch.entity === "task" && row.parentId && !(await live(tasks, row.parentId))) throw bad;
  if (ch.entity === "task_tag" && (!(await live(tasks, row.taskId)) || !(await live(tags, row.tagId)))) throw bad;
  if (ch.entity === "attachment" && !(await live(tasks, row.taskId))) throw bad;
  if (ch.entity === "event" && row.seriesId && !(await live(events, row.seriesId))) throw bad;
  if (ch.entity === "event_alarm" && !(await live(events, row.eventId))) throw bad;
}

/**
 * Roles of a shared calendar (D-091): the owner changes the calendar itself, owner and write change events,
 * read and busy change nothing but their own membership row and reminders. A private event of someone else
 * reaches a member only as busy time, so it cannot be pushed back either.
 */
function checkCalendarRole(ch: Change, existing: any, parsed: Record<string, any>, master: any, role: string | undefined, auth: Auth, invite?: { canEdit: boolean }) {
  if (ch.entity === "calendar" && existing && role !== "owner") throw new Reject("forbidden");
  if (ch.entity === "event" && role === "attendee") {
    // an attendee answers; changing the event needs the organizer's "attendees can edit", and never its privacy,
    // that switch itself, or deleting it (an attendee declines instead)
    if (!invite?.canEdit) throw new Reject("attendee_read_only");
    if ("private" in parsed || "attendees_can_edit" in parsed || ch.deleted || ch.restored) throw new Reject("forbidden");
    return;
  }
  if (ch.entity === "event_attendee") {
    const names = Object.keys(parsed);
    if (role === "attendee") {
      // their own row: the answer and where they see the event, nothing else
      if (ch.deleted || ch.restored || names.some((n) => n !== "response" && n !== "display_calendar_id")) throw new Reject("forbidden");
      return;
    }
    if (role !== "owner" && role !== "write") throw new Reject("forbidden");
    // the organizer's side invites and removes; the answer belongs to the attendee
    if (names.some((n) => n !== "event_id" && n !== "user_id")) throw new Reject("forbidden");
    if (existing && names.length) throw new Reject("forbidden");
    return;
  }
  if (ch.entity === "event") {
    if (role !== "owner" && role !== "write") throw new Reject("forbidden");
    // an override of someone else's private series is as private as the series, new or existing (D-101)
    if (existing && hiddenFrom(existing, master, auth.userId, role)) throw new Reject("forbidden");
    if (!existing && master && hiddenFrom(master, null, auth.userId, role)) throw new Reject("forbidden");
    // only the creator (or the owner) decides whether an event is private
    if ("private" in parsed && existing && role !== "owner" && effectiveCreator(existing, master) !== auth.userId) throw new Reject("forbidden");
  }
  if (ch.entity === "event_alarm" && role === "busy") throw new Reject("forbidden");
  if (ch.entity === "event_guest") {
    // the organizer's side adds, renames and removes guests; the answer comes only from the guest's page (D-107)
    if (role !== "owner" && role !== "write") throw new Reject("forbidden");
  }
}

/** The UTC range columns of an event from its merged times (cal-core); a bad time, zone or rule rejects the change. */
function eventBounds(existing: any, set: Record<string, any>) {
  const timeCols = ["start", "startTz", "end", "endTz", "rrule", "rdates", "exdates"];
  if (existing && !timeCols.some((c) => c in set)) return;
  const v = (c: string) => (c in set ? set[c] : existing?.[c]);
  try {
    const b = calCore.bounds({
      start: v("start"), start_tz: v("startTz") ?? null, end: v("end"), end_tz: v("endTz") ?? null,
      rrule: v("rrule") ?? null, rdates: v("rdates") ?? [], exdates: v("exdates") ?? [],
    });
    set.startUtc = new Date(b.start_utc);
    set.endUtc = b.end_utc ? new Date(b.end_utc) : null;
  } catch (e) {
    if (e instanceof CalCoreError) throw new Reject("validation", e.message);
    throw e;
  }
}

/** Cross-record rules: references stay inside the list, one level of subtasks, no impersonation. */
async function checkRefs(tx: any, ch: Change, p: Record<string, any>, auth: Auth) {
  const inList = async (table: any, id: string) =>
    !!(await tx.select({ id: table.id }).from(table)
      .where(and(eq(table.id, id), eq(table.listId, ch.list_id), isNull(table.deletedAt))))[0];
  const bad = (m: string) => new Reject("validation", m);

  if (ch.entity === "task") {
    if (p.assignee_id && !(await memberRole(tx, ch.list_id, p.assignee_id))) throw bad("assignee is not a list member");
    if (p.completed_by && p.completed_by !== auth.userId) throw bad("completed_by must be the caller");
    if (p.parent_id) {
      if (p.parent_id === ch.id) throw bad("task cannot be its own parent");
      const [par] = await tx.select({ pp: tasks.parentId }).from(tasks)
        .where(and(eq(tasks.id, p.parent_id), eq(tasks.listId, ch.list_id), isNull(tasks.deletedAt)));
      if (!par || par.pp) throw bad("invalid parent or nesting deeper than one level");
      const [child] = await tx.select({ id: tasks.id }).from(tasks)
        .where(and(eq(tasks.parentId, ch.id), isNull(tasks.deletedAt))).limit(1);
      if (child) throw bad("task with subtasks cannot become a subtask");
    }
  }
  if (ch.entity === "task_tag") {
    if (p.task_id && !(await inList(tasks, p.task_id))) throw bad("task not in list");
    if (p.tag_id && !(await inList(tags, p.tag_id))) throw bad("tag not in list");
  }
  if (ch.entity === "attachment" && p.task_id && !(await inList(tasks, p.task_id))) throw bad("task not in list");
  if (ch.entity === "event") {
    const inCal = async (id: string) => (await tx.select().from(events)
      .where(and(eq(events.id, id), eq(events.calendarId, ch.list_id), isNull(events.deletedAt))))[0];
    if ("series_id" in p || "recurrence_id" in p) {
      if (!p.series_id !== !p.recurrence_id) throw bad("an override needs both series_id and recurrence_id");
      if (p.series_id) {
        const master = await inCal(p.series_id);
        if (!master || master.seriesId) throw bad("series_id must be a master event in the same calendar");
        if ("uid" in p && p.uid !== master.uid) throw bad("an override has the uid of its master");
      }
    }
    if (p.split_from && !(await inCal(p.split_from))) throw bad("split_from is not an event in this calendar");
  }
  if (ch.entity === "event_attendee") {
    if (p.event_id) {
      const [e] = await tx.select({ seriesId: events.seriesId }).from(events)
        .where(and(eq(events.id, p.event_id), eq(events.calendarId, ch.list_id), isNull(events.deletedAt)));
      if (!e || e.seriesId) throw bad("event_id must be a single event or a series master in this calendar");
    }
    if (p.user_id) {
      if (p.user_id === auth.userId) throw bad("the organizer does not invite themself");
      const [u] = await tx.execute(sql`select 1 from users where id = ${p.user_id} and status = 'active'`).then((r: any) => r.rows);
      if (!u) throw bad("no such user");
    }
    if (p.display_calendar_id && !(await calendarRole(tx, p.display_calendar_id, auth.userId))) throw bad("display_calendar_id must be one of your calendars");
    if (p.event_id && p.user_id) { // a new invitation
      const [n] = (await tx.execute(sql`select count(*)::int as n from event_attendees where event_id = ${p.event_id} and deleted_at is null`)).rows;
      if (n.n >= MAX_ATTENDEES) throw new Reject("too_many_attendees");
    }
  }
  if (ch.entity === "event_guest" && p.event_id) {
    const [e] = await tx.select({ seriesId: events.seriesId }).from(events)
      .where(and(eq(events.id, p.event_id), eq(events.calendarId, ch.list_id), isNull(events.deletedAt)));
    if (!e || e.seriesId) throw bad("event_id must be a single event or a series master in this calendar");
    const [n] = (await tx.execute(sql`select count(*)::int as n from event_guests where event_id = ${p.event_id} and deleted_at is null`)).rows;
    if (n.n >= GUESTS_MAX) throw new Reject("too_many_guests");
    if (p.email && (await tx.execute(sql`select 1 from event_guests where event_id = ${p.event_id} and email = ${p.email} and deleted_at is null`)).rows.length) {
      throw new Reject("already_invited");
    }
  }
  if (ch.entity === "event_alarm" && p.event_id) {
    const [e] = await tx.select({ id: events.id }).from(events)
      .where(and(eq(events.id, p.event_id), eq(events.calendarId, ch.list_id), isNull(events.deletedAt)));
    if (!e) throw bad("event not in calendar");
  }
  if (ch.entity === "completion") {
    if (p.task_id && !(await inList(tasks, p.task_id))) throw bad("task not in list");
    if (p.completed_by && p.completed_by !== auth.userId) throw bad("completed_by must be the caller");
  }
}

const MAX_ATTENDEES = 100;
const ARCHIVE_DAYS = 90; // D-024: older completed tasks are fetched via /archive, not synced

/** Completed tasks older than the sync window, newest first, for on-demand viewing (D-024). Read-only, not part of the cursor. */
export async function archive(db: Db, userId: string, o: { listId?: string; before?: Date; limit: number }) {
  const mine = db.select({ id: listMembers.listId }).from(listMembers)
    .where(and(eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
  const cutoff = new Date(Date.now() - ARCHIVE_DAYS * 86_400_000);
  const upper = o.before && o.before < cutoff ? o.before : cutoff;
  const rows = await db.select().from(tasks)
    .where(and(inArray(tasks.listId, mine), isNull(tasks.deletedAt), lt(tasks.completedAt, upper), o.listId ? eq(tasks.listId, o.listId) : undefined))
    .orderBy(desc(tasks.completedAt), tasks.id).limit(o.limit + 1);
  return { records: rows.slice(0, o.limit).map((r) => toRecord("task", r)), has_more: rows.length > o.limit };
}

/**
 * One page of changes after the cursor. Every query reads the same snapshot: with a snapshot each, a write committed
 * between two of them showed its later records but not its earlier ones, and next_cursor moved past those for good.
 * Seq order is commit order (writers take lock 2), so whatever the snapshot misses has a higher seq than all it holds.
 */
export async function pull(db: Db, userId: string, cursor: number, limit: number, modules: Module[] = ["tasks"]) {
  return db.transaction((tx) => readChanges(tx, userId, cursor, limit, modules), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function readChanges(tx: Exec, userId: string, cursor: number, limit: number, modules: Module[]) {
  const [state] = await tx.select().from(syncState);
  if (cursor > 0 && BigInt(cursor) < (state?.purgedSeq ?? 0n)) throw new ApiError(410, "cursor_expired");

  const c = BigInt(cursor);
  const myLists = tx.select({ id: listMembers.listId }).from(listMembers)
    .where(and(eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
  const myCalendars = tx.select({ id: calendarMembers.calendarId }).from(calendarMembers)
    .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)));
  const cutoff = new Date(Date.now() - ARCHIVE_DAYS * 86_400_000);
  const withCalendar = modules.includes("calendar");
  const roles = new Map<string, string>(withCalendar
    ? (await tx.select({ c: calendarMembers.calendarId, r: calendarMembers.role }).from(calendarMembers)
      .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)))).map((r) => [r.c, r.r])
    : []);
  // events the user is invited to (D-091): seen in full through the invitation, whatever their role in that calendar
  const invitedTo = sql`select ${eventAttendees.eventId} from ${eventAttendees} where ${eventAttendees.userId} = ${userId} and ${eventAttendees.deletedAt} is null`;
  const invites = new Set(withCalendar ? (await tx.select({ e: eventAttendees.eventId }).from(eventAttendees)
    .where(and(eq(eventAttendees.userId, userId), isNull(eventAttendees.deletedAt)))).map((r) => r.e) : []);
  const invitedRow = (r: any) => invites.has(r.id) || (!!r.seriesId && invites.has(r.seriesId));
  // busy-only view (D-091): the role Busy, or a private event of someone else in a calendar the user does not own
  const busy = (row: any, master?: any) => !invitedRow(row) &&
    (roles.get(row.calendarId) === "busy" || hiddenFrom(row, master, userId, roles.get(row.calendarId)));

  const items: { seq: bigint; record?: any; removed?: any; calRemoved?: any }[] = [];
  for (const [entity, spec] of Object.entries(ENTITIES)) {
    if (!modules.includes(spec.module) || spec.container === "none") continue;
    const t = spec.table;
    const inMine = inArray(t[spec.listCol], spec.container === "calendar" ? myCalendars : myLists);
    // attendees (D-091) reach an event, its overrides and its attendee rows through the invitation; their own
    // reminders and their own attendee row (also when it went) wherever they are
    const scope = entity === "event" ? or(inMine, sql`${events.id} in (${invitedTo})`, sql`${events.seriesId} in (${invitedTo})`)
      : entity === "event_alarm" ? undefined
      : entity === "event_attendee" ? or(inMine, sql`${eventAttendees.eventId} in (${invitedTo})`, eq(eventAttendees.userId, userId))
      : entity === "event_guest" ? or(inMine, sql`${eventGuests.eventId} in (${invitedTo})`)
      : inMine;
    const rows = await tx.select().from(t)
      .where(and(
        gt(t.seq, c), scope,
        entity === "task" ? or(isNull(tasks.completedAt), gt(tasks.completedAt, cutoff)) : undefined,
        spec.personal ? eq(t[spec.ownerCol!], userId) : undefined,
      ))
      .orderBy(t.seq).limit(limit + 1);
    // overrides take their privacy from the series (D-101)
    const seriesIds = entity === "event" ? [...new Set((rows as any[]).map((r) => r.seriesId).filter(Boolean))] : [];
    const masters = new Map((seriesIds.length
      ? await tx.select({ id: events.id, private: events.private, createdBy: events.createdBy }).from(events).where(inArray(events.id, seriesIds))
      : []).map((m) => [m.id, m]));
    if (entity === "event_attendee" || entity === "event_guest") {
      // who else is invited is for those who see the event's content: members (not busy, not someone's private event) and attendees
      const evs = new Map((rows.length ? await tx.select().from(events).where(inArray(events.id, (rows as any[]).map((r) => r.eventId))) : [])
        .map((e) => [e.id, e]));
      for (const r of rows as any[]) {
        const e = evs.get(r.eventId);
        const role = roles.get(r.calendarId);
        const ok = r.userId === userId || invites.has(r.eventId) || (!!role && role !== "busy" && !!e && !hiddenFrom(e, null, userId, role));
        items.push({ seq: r.seq, record: ok ? toRecord(entity, r) : undefined });
      }
      continue;
    }
    // an invited event whose calendar went to the trash is gone for an attendee who is not a member there
    const goneCals = entity === "event" ? new Map((await (async () => {
      const ids = [...new Set((rows as any[]).filter((r) => !roles.has(r.calendarId)).map((r) => r.calendarId as string))];
      return ids.length ? tx.select({ id: calendars.id, d: calendars.deletedHlc }).from(calendars).where(and(inArray(calendars.id, ids), sql`${calendars.deletedAt} is not null`)) : [];
    })()).map((x) => [x.id, x.d])) : new Map();
    for (const r of rows as any[]) {
      const rec: any = toRecord(entity, r, { busy: entity === "event" && busy(r, masters.get(r.seriesId)) });
      if (goneCals.has(r.calendarId) && !rec.deleted) rec.deleted = goneCals.get(r.calendarId);
      items.push({ seq: r.seq, record: rec });
    }
  }
  if (modules.includes("links")) {
    // both ends must be visible (D-101); a link the user cannot see only moves the cursor on
    // a link in the trash whose end was purged still has to reach those who see its other end
    const end = (type: any, id: any) => sql`(${endVisible(type, id, userId)} or (${links.deletedAt} is not null and not ${endExists(type, id)}))`;
    const rows = await tx.select().from(links).where(and(
      gt(links.seq, c), end(links.sourceType, links.sourceId), end(links.targetType, links.targetId),
      or(endExists(links.sourceType, links.sourceId), endExists(links.targetType, links.targetId)),
    )).orderBy(links.seq).limit(limit + 1);
    for (const r of rows) {
      let ok = true;
      for (const [type, id] of [[r.sourceType, r.sourceId], [r.targetType, r.targetId]] as const) {
        if (type === "note" && !(await seesNote(tx, userId, id)) && !(r.deletedAt && !(await noteExists(tx, id)))) ok = false;
      }
      items.push({ seq: r.seq, record: ok ? toRecord("link", r) : undefined });
    }
  }
  if (modules.includes("tasks")) {
    const removals = await tx.select().from(listRemovals)
      .where(and(eq(listRemovals.userId, userId), gt(listRemovals.seq, c))).orderBy(listRemovals.seq).limit(limit + 1);
    for (const r of removals) items.push({ seq: r.seq, removed: { list_id: r.listId, seq: Number(r.seq) } });
  }
  if (withCalendar) {
    const removals = await tx.select().from(calendarRemovals)
      .where(and(eq(calendarRemovals.userId, userId), gt(calendarRemovals.seq, c))).orderBy(calendarRemovals.seq).limit(limit + 1);
    for (const r of removals) items.push({ seq: r.seq, calRemoved: { calendar_id: r.calendarId, seq: Number(r.seq) } });
  }

  items.sort((a, b) => (a.seq < b.seq ? -1 : 1));
  const page = items.slice(0, limit);
  return {
    records: page.flatMap((i) => (i.record ? [i.record] : [])),
    list_removed: page.flatMap((i) => (i.removed ? [i.removed] : [])),
    ...(withCalendar ? { calendar_removed: page.flatMap((i) => (i.calRemoved ? [i.calRemoved] : [])) } : {}),
    next_cursor: page.length ? Number(page[page.length - 1]!.seq) : cursor,
    has_more: items.length > limit,
    server_hlc: serverHlc(),
  };
}
