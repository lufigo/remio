import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/index.js";
import { davNames, eventAlarms, events } from "../../db/schema.js";
import { calCore, CalCoreError, type IcsEvent } from "../../lib/cal-core.js";
import { toIcs } from "../calendar/feeds.js";
import { columnsOf, ICS_FIELD_NAMES, ICS_FIELDS, type IcsField } from "../calendar/fields.js";
import { effectiveCreator, hiddenFrom } from "../calendar/privacy.js";
import { pushAtomic, type Change, type Ctx } from "../sync/engine.js";
import type { DavAuth } from "./auth.js";
import { unfold } from "./ical.js";
import { DavError, defaultName, hlcAfter, namesOf, uidOfName, writableEvents, type EventColl } from "./store.js";
import { CALDAV, davError, href } from "./xml.js";

/**
 * Event objects of the CalDAV server (D-105): one object is a series with its overrides (or a single event). The
 * body comes from cal-core like the ICS export; a PUT becomes changes that go through the sync engine, so roles,
 * read-only calendars, private events and the trash work as for a push from an app.
 */
type Row = typeof events.$inferSelect;
type AlarmRow = typeof eventAlarms.$inferSelect;
const BUSY_TITLE = { cs: "Obsazeno", en: "Busy" } as const;
const MAX_ALARMS = 10;

const norm = (v: unknown) => (v === "" || (Array.isArray(v) && !v.length) ? "null" : JSON.stringify(v ?? null));
const SERIES_ONLY = new Set<IcsField>(["rrule", "rdates", "exdates"]);
/** Fields an occurrence always has of its own. */
const OCCURRENCE = new Set<string>(["start", "end", "start_tz", "end_tz", "all_day"]);
const fieldsFor = (override: boolean) => (override ? ICS_FIELD_NAMES.filter((n) => !SERIES_ONLY.has(n)) : ICS_FIELD_NAMES);
/** What an app sees of a row: an override takes the fields it never set from its master (D-101). */
const effective = (row: Row, master: Row | undefined, n: IcsField) =>
  master && !(n in ((row.hlc ?? {}) as object)) ? (master as any)[ICS_FIELDS[n]] : (row as any)[ICS_FIELDS[n]];

/** The original VEVENT without its alarms: an app gets the user's own alarms instead (D-092). */
function withoutAlarms(raw: string): string {
  const out: string[] = [];
  let depth = 0;
  for (const line of unfold(raw)) {
    const u = line.toUpperCase();
    if (u.startsWith("BEGIN:VALARM")) { depth++; continue; }
    if (depth) { if (u.startsWith("END:VALARM")) depth--; continue; }
    out.push(line);
  }
  return out.join("\r\n");
}

/** `If-Match` and `If-None-Match` hold a list of ETags or `*`; weak tags count as their strong form. */
export function etagMatches(header: string, etag: string | null): boolean {
  if (!etag) return false;
  return header.split(",").map((t) => t.trim().replace(/^W\//, "")).some((t) => t === "*" || t === etag);
}
export type Cond = { ifMatch?: string; ifNoneMatch?: string };
function checkCond(cond: Cond, etag: string | null) {
  if (cond.ifNoneMatch && (cond.ifNoneMatch.trim() === "*" ? !!etag : etagMatches(cond.ifNoneMatch, etag))) throw new DavError(412);
  if (cond.ifMatch && !etagMatches(cond.ifMatch, etag)) throw new DavError(412);
}

export async function eventEtag(db: Pick<Db, "execute">, c: EventColl, uid: string, userId: string): Promise<string | null> {
  const [r] = (await db.execute(sql`select max(e.seq) as s, bool_or(e.deleted_at is null and e.series_id is null) as live,
      (select max(a.seq) from event_alarms a join events x on x.id = a.event_id
        where x.calendar_id = ${c.id} and x.uid = ${uid} and a.user_id = ${userId}) as a
    from events e where e.calendar_id = ${c.id} and e.uid = ${uid}`)).rows as { s: string | null; live: boolean | null; a: string | null }[];
  if (!r?.live) return null;
  return `"${Number(r.s ?? 0)}-${Number(r.a ?? 0)}-${c.memberSeq}"`;
}

/** The UID behind a name in the collection, or null. */
export async function uidAt(db: Pick<Db, "select">, c: EventColl, name: string): Promise<string | null> {
  const [m] = await db.select({ uid: davNames.uid }).from(davNames).where(and(eq(davNames.containerId, c.id), eq(davNames.name, name)));
  return m?.uid ?? uidOfName(name);
}

/** The object as an .ics body, or null when it is not there. */
export async function eventBody(db: Db, c: EventColl, uid: string, a: DavAuth): Promise<string | null> {
  const rows = await db.select().from(events).where(and(eq(events.calendarId, c.id), eq(events.uid, uid), isNull(events.deletedAt)));
  return renderEvents(db, c, rows, a);
}

/** Bodies of many objects at once (a multiget or a calendar query), by UID. */
export async function eventBodies(db: Db, c: EventColl, uids: string[], a: DavAuth): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < uids.length; i += 500) {
    const chunk = uids.slice(i, i + 500);
    const rows = await db.select().from(events).where(and(eq(events.calendarId, c.id), inArray(events.uid, chunk), isNull(events.deletedAt)));
    const alarms = rows.length ? await db.select().from(eventAlarms)
      .where(and(inArray(eventAlarms.eventId, rows.map((r) => r.id)), eq(eventAlarms.userId, a.userId), isNull(eventAlarms.deletedAt))) : [];
    const byUid = new Map<string, Row[]>();
    for (const r of rows) { const l = byUid.get(r.uid); if (l) l.push(r); else byUid.set(r.uid, [r]); }
    for (const [uid, rs] of byUid) {
      const body = await renderEvents(db, c, rs, a, alarms);
      if (body) out.set(uid, body);
    }
  }
  return out;
}

async function renderEvents(db: Db, c: EventColl, rows: Row[], a: DavAuth, alarmRows?: AlarmRow[]): Promise<string | null> {
  const master = rows.find((r) => !r.seriesId);
  if (!master) return null;
  const ids = rows.map((r) => r.id);
  const alarms = alarmRows ?? await db.select().from(eventAlarms)
    .where(and(inArray(eventAlarms.eventId, ids), eq(eventAlarms.userId, a.userId), isNull(eventAlarms.deletedAt)));
  const byEvent = new Map<string, { at?: string; offset_min?: number }[]>();
  for (const x of alarms) {
    const v = x.at ? { at: x.at.toISOString() } : { offset_min: x.offsetMin ?? 0 };
    const l = byEvent.get(x.eventId); if (l) l.push(v); else byEvent.set(x.eventId, [v]);
  }
  const alarmsOf = (id: string) => byEvent.get(id) ?? [];
  const out: Partial<IcsEvent>[] = [];
  for (const r of [master, ...rows.filter((r) => r.seriesId === master.id)]) {
    const m = r === master ? undefined : master;
    const busy = c.role === "busy" || hiddenFrom(r, m, a.userId, c.role);
    // the user's own alerts stay on someone else's private event too, so an app that writes the object back keeps them;
    // the busy role has none
    const e = toIcs(r, m, { busy, busyTitle: BUSY_TITLE[a.locale], alarms: alarmsOf(r.id) });
    if (c.role !== "busy") e.alarms = alarmsOf(r.id); else delete e.alarms;
    // what remio does not model (attendees, X- properties of the app) goes back as it came, never in the busy view
    if (!busy && r.rawIcal) e.raw = withoutAlarms(r.rawIcal);
    out.push(e);
  }
  const last = rows.reduce((t, r) => Math.max(t, r.updatedAt.getTime()), 0);
  return calCore.icsWrite({ now: new Date(last).toISOString().replace(/\.\d{3}Z$/, "Z"), events: out, object: true });
}

const alarmKey = (x: { offset_min?: number | null; at?: string | Date | null }) =>
  x.at ? `a${new Date(x.at).toISOString()}` : `o${x.offset_min ?? 0}`;

/** Parses a PUT body: one UID, at least one VEVENT. */
function parseBody(body: string) {
  let parsed;
  try { parsed = calCore.icsParse(body); } catch (e) {
    if (e instanceof CalCoreError) throw new DavError(400, davError(`{${CALDAV}}valid-calendar-data`));
    throw e;
  }
  if (!parsed.events.length) {
    if (/^BEGIN:VTODO/im.test(body)) throw new DavError(403, davError(`{${CALDAV}}supported-calendar-component`));
    throw new DavError(400, davError(`{${CALDAV}}valid-calendar-object-resource`));
  }
  // a series with its moved occurrences is one push under the server's write lock, so it is as big as a sync push may be
  if (parsed.events.length > MAX_OCCURRENCES) throw new DavError(403, davError(`{${CALDAV}}max-resource-size`));
  const uid = parsed.events[0]!.uid;
  if (!uid || uid.length > 1000 || /[\u0000-\u001F\u007F]/.test(uid) || parsed.events.some((e) => e.uid !== uid)) throw new DavError(400, davError(`{${CALDAV}}valid-calendar-object-resource`));
  // master first, an occurrence once
  const seen = new Set<string>();
  const evs = [...parsed.events].sort((x, y) => Number(!!x.recurrence_id) - Number(!!y.recurrence_id))
    .filter((e) => { const k = e.recurrence_id ?? ""; if (seen.has(k)) return false; seen.add(k); return true; });
  return { uid, evs };
}

const MAX_OCCURRENCES = 500; // as /sync/push takes at once

export const forbidden = () => new DavError(403, davError("{DAV:}need-privileges"));

/** PUT of an event object. Returns whether it was created and its new ETag. */
export async function putEvent(db: Db, a: DavAuth, c: EventColl, name: string, body: string, cond: Cond, ctx: Ctx, base: string) {
  const { uid, evs } = parseBody(body);
  const content = writableEvents(c);
  let created = false;
  await pushAtomic(db, a, async (tx) => {
    const atName = await uidAt(tx, c, name);
    const etag = atName ? await eventEtag(tx, c, atName, a.userId) : null;
    checkCond(cond, etag);
    if (etag && atName !== uid) throw new DavError(409, davError(`{${CALDAV}}no-uid-conflict`));
    const all: Row[] = await tx.select().from(events).where(and(eq(events.calendarId, c.id), eq(events.uid, uid))).for("update");
    const live = all.filter((r) => !r.deletedAt);
    if (!etag && live.some((r) => !r.seriesId)) {
      // the UID is already here under another name
      const names = await namesOf(tx, c.id);
      const other = names.find((n) => n.uid === uid)?.name ?? defaultName(uid, new Set(names.map((n) => n.name)));
      throw new DavError(409, davError(`{${CALDAV}}no-uid-conflict`, href(`${base}${encodeURIComponent(other)}`)));
    }
    created = !etag;
    const alarms: AlarmRow[] = await tx.select().from(eventAlarms)
      .where(and(eq(eventAlarms.calendarId, c.id), eq(eventAlarms.userId, a.userId), isNull(eventAlarms.deletedAt),
        all.length ? inArray(eventAlarms.eventId, all.map((r) => r.id)) : sql`false`));
    const h = hlcAfter([...all, ...alarms], ctx.now);
    const F = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { v, hlc: h }]));
    const change = (entity: string, id: string, fields: Record<string, unknown>, extra: Partial<Change> = {}): Change =>
      ({ change_id: randomUUID(), entity, id, list_id: c.id, fields: F(fields), ...extra });

    const liveBy = new Map(live.map((r) => [r.recurrenceId ?? "", r]));
    const deadBy = new Map(all.filter((r) => r.deletedAt).map((r) => [r.recurrenceId ?? "", r]));
    let master = liveBy.get("");
    let masterId = master?.id;
    const changes: Change[] = [];
    const seen = new Set<string>();
    let masterEv: IcsEvent | undefined;
    const masterCols = evs[0] && !evs[0].recurrence_id ? columnsOf(evs[0]) : undefined;
    for (const ev0 of evs) {
      // an occurrence whose series is neither here nor in the body comes in as an event of its own (like import)
      const ev = ev0.recurrence_id && !masterId ? { ...ev0, recurrence_id: null } : ev0;
      const rid = ev.recurrence_id ?? null;
      const key = rid ?? "";
      if (seen.has(key)) continue;
      seen.add(key);
      if (!rid) masterEv = ev;
      const cols = columnsOf(ev);
      const L = liveBy.get(key);
      const m = rid ? master : undefined;
      if (L) {
        // a read-only calendar, or someone else's private event: the app may only change the user's own alerts
        if (!content || hiddenFrom(L, m, a.userId, c.role)) continue;
        const fields: Record<string, unknown> = {};
        for (const n of fieldsFor(!!rid)) {
          const next = cols[ICS_FIELDS[n]];
          if (norm(effective(L, m, n)) === norm(next)) continue;
          // an inherited field that follows the series' new value stays inherited
          if (m && masterCols && !(n in ((L.hlc ?? {}) as object)) && norm(masterCols[ICS_FIELDS[n]]) === norm(next)) continue;
          if (n === "private" && c.role !== "owner" && effectiveCreator(L, m) !== a.userId) continue;
          fields[n] = next;
        }
        if (ev.raw && ev.raw !== L.rawIcal) fields.raw_ical = ev.raw;
        if (Object.keys(fields).length) changes.push(change("event", L.id, fields));
        continue;
      }
      if (!content) throw forbidden();
      const fields: Record<string, unknown> = { raw_ical: ev.raw ?? null };
      for (const n of fieldsFor(!!rid)) {
        // a new occurrence keeps only what differs from its series, the rest it inherits (D-101)
        const fromSeries = rid && master ? (masterCols ? masterCols[ICS_FIELDS[n]] : (master as any)[ICS_FIELDS[n]]) : undefined;
        if (rid && master && !OCCURRENCE.has(n) && norm(fromSeries) === norm(cols[ICS_FIELDS[n]])) continue;
        fields[n] = cols[ICS_FIELDS[n]];
      }
      const dead = deadBy.get(key);
      if (dead) {
        changes.push(change("event", dead.id, fields, { restored: h }));
        if (!rid) { masterId = dead.id; master = { ...dead, ...cols } as Row; }
      } else {
        const id = randomUUID();
        changes.push(change("event", id, { uid, series_id: rid ? masterId : null, recurrence_id: rid, ...fields }));
        if (!rid) { masterId = id; master = { id, ...cols, hlc: {} } as unknown as Row; }
      }
    }
    for (const [key, L] of liveBy) {
      if (seen.has(key)) continue;
      if (!content || hiddenFrom(L, key ? master : undefined, a.userId, c.role)) throw forbidden();
      changes.push(change("event", L.id, {}, { deleted: h }));
    }
    // the user's own alerts on the series (D-092): what the app sent replaces what was there
    if (masterId && masterEv) {
      const want = new Map<string, { offset_min?: number; at?: string }>();
      for (const x of masterEv.alarms ?? []) if (want.size < MAX_ALARMS) want.set(alarmKey(x), x);
      const have = new Map(alarms.filter((x) => x.eventId === masterId).map((x) => [alarmKey({ offset_min: x.offsetMin, at: x.at }), x]));
      for (const [k, x] of have) if (!want.has(k)) changes.push(change("event_alarm", x.id, {}, { deleted: h }));
      for (const [k, x] of want) {
        if (have.has(k)) continue;
        changes.push(change("event_alarm", randomUUID(), x.at
          ? { event_id: masterId, at: new Date(x.at).toISOString(), offset_min: null, urgent: false }
          : { event_id: masterId, offset_min: x.offset_min ?? 0, at: null, urgent: false }));
      }
    }
    if (created) {
      // the name the app chose, when it is not the one remio would give
      await tx.delete(davNames).where(and(eq(davNames.containerId, c.id), or(eq(davNames.name, name), eq(davNames.uid, uid))));
      const names = await namesOf(tx, c.id);
      if (name !== defaultName(uid, new Set(names.map((n) => n.name)))) await tx.insert(davNames).values({ containerId: c.id, name, uid });
    }
    return changes;
  }, ctx);
  return { created, etag: await eventEtag(db, c, uid, a.userId) };
}

/** DELETE of an event object: the series with its overrides goes to the trash (D-042). */
export async function deleteEvent(db: Db, a: DavAuth, c: EventColl, name: string, cond: Cond, ctx: Ctx) {
  await pushAtomic(db, a, async (tx) => {
    const uid = await uidAt(tx, c, name);
    const etag = uid ? await eventEtag(tx, c, uid, a.userId) : null;
    if (!etag) throw new DavError(404);
    checkCond(cond, etag);
    const rows: Row[] = await tx.select().from(events).where(and(eq(events.calendarId, c.id), eq(events.uid, uid!), isNull(events.deletedAt)));
    const master = rows.find((r) => !r.seriesId);
    if (!writableEvents(c) || rows.some((r) => hiddenFrom(r, r.seriesId ? master : undefined, a.userId, c.role))) throw forbidden();
    const h = hlcAfter(rows, ctx.now);
    return rows.map((r): Change => ({ change_id: randomUUID(), entity: "event", id: r.id, list_id: c.id, fields: {}, deleted: h }));
  }, ctx);
}
