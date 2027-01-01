import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../../../db/index.js";
import { caldavAccounts, caldavCollections, caldavObjects, calendars, events } from "../../../db/schema.js";
import { calCore, CalCoreError, type IcsEvent } from "../../../lib/cal-core.js";
import { cmpHlc, serverHlc } from "../../../lib/hlc.js";
import type { SecretBox } from "../../../lib/secretbox.js";
import type { Notifier } from "../../sync/notifier.js";
import { toIcs } from "../feeds.js";
import { columnsOf, ICS_FIELD_NAMES, ICS_FIELDS, ownFields, type IcsField } from "../fields.js";
import { calendarSettings } from "../settings.js";
import { ctagOf, deleteObject, getObject, getObjects, listObjects, putObject, type Creds, type Dav, type RemoteObject } from "./client.js";
import { CalDavError, type DavTransport } from "./transport.js";

/**
 * Two-way sync of a connected CalDAV collection (D-093). remio keeps its own copy, which clients edit offline like
 * any calendar; the server downloads what changed outside, merges it field by field against the version it last
 * downloaded (three-way, LWW by HLC) and writes local changes back with If-Match, merging again on 412.
 * A field changed outside gets the time of LAST-MODIFIED, or of the download when that is missing or in the future.
 */
export type CalDavDeps = { transport: DavTransport; box: SecretBox };

type Row = typeof events.$inferSelect;
type Fields = Partial<Record<IcsField, unknown>>;
type Base = Record<string, Fields>;

const DEFAULT_INTERVAL_MIN = 15;
const MAX_BACKOFF_MIN = 24 * 60;
// an empty text or list is the same as none: an .ics file cannot tell them apart
const norm = (v: unknown) => (v === "" || (Array.isArray(v) && !v.length) ? "null" : JSON.stringify(v ?? null));
/** An override is one occurrence: it has no rule of its own, whatever its master has. */
const SERIES_ONLY = new Set<IcsField>(["rrule", "rdates", "exdates"]);
const fieldsFor = (override: boolean) => (override ? ICS_FIELD_NAMES.filter((n) => !SERIES_ONLY.has(n)) : ICS_FIELD_NAMES);
const ridKey = (rid: string | null | undefined) => rid ?? "";

export const sealCreds = (box: SecretBox, c: Creds) => box.seal(JSON.stringify(c));
export const openCreds = (box: SecretBox, enc: string) => JSON.parse(box.open(enc)) as Creds;

/** Sync fields of a parsed event, in the form `base` keeps them. */
const fieldsOf = (ev: IcsEvent): Fields => {
  const cols = columnsOf(ev);
  return Object.fromEntries(ICS_FIELD_NAMES.map((n) => [n, cols[ICS_FIELDS[n]]]));
};
/** What a client sees of a row: an override takes the fields it never set from its master (D-101). */
const effective = (row: Row, master: Row | undefined, n: IcsField) =>
  master && !(n in ((row.hlc ?? {}) as object)) ? (master as any)[ICS_FIELDS[n]] : (row as any)[ICS_FIELDS[n]];

function remoteHlc(ev: IcsEvent, now: number) {
  const t = ev.last_modified ? Date.parse(ev.last_modified) : NaN;
  return `${Number.isFinite(t) && t <= now ? t : now}.0000.caldav`;
}

function boundsOf(v: (c: string) => any) {
  const b = calCore.bounds({
    start: v("start"), start_tz: v("startTz") ?? null, end: v("end"), end_tz: v("endTz") ?? null,
    rrule: v("rrule") ?? null, rdates: v("rdates") ?? [], exdates: v("exdates") ?? [],
  });
  return { startUtc: new Date(b.start_utc), endUtc: b.end_utc ? new Date(b.end_utc) : null };
}

type Ctx = { calendarId: string; ownerId: string; now: number };

/**
 * Merges one downloaded object into the calendar. Returns whether something changed locally and whether the
 * local copy has something the server does not (then it is written out).
 */
export async function mergeObject(tx: any, c: Ctx, obj: RemoteObject): Promise<{ changed: boolean; dirty: boolean; error?: string }> {
  let parsed;
  try { parsed = calCore.icsParse(obj.data); } catch (e) {
    if (e instanceof CalCoreError) return { changed: false, dirty: false, error: "invalid_data" };
    throw e;
  }
  const uid = parsed.events[0]?.uid;
  if (!uid) return { changed: false, dirty: false, error: "invalid_data" };
  const remote = parsed.events.filter((e) => e.uid === uid);
  const [row] = await tx.select().from(caldavObjects).where(and(eq(caldavObjects.calendarId, c.calendarId),
    sql`(${caldavObjects.href} = ${obj.href} or ${caldavObjects.uid} = ${uid})`));
  const base: Base = (row?.base ?? {}) as Base;
  const all: Row[] = await tx.select().from(events).where(and(eq(events.calendarId, c.calendarId), eq(events.uid, uid)));
  const live = all.filter((r) => !r.deletedAt);
  const byKey = new Map(live.map((r) => [ridKey(r.recurrenceId), r]));
  const trashed = new Map(all.filter((r) => r.deletedAt).map((r) => [ridKey(r.recurrenceId), r]));
  let master = byKey.get("");
  let changed = false, dirty = false;
  const nowDate = new Date(c.now);
  const nextBase: Base = {};

  // the master first: overrides point at it
  for (const ev of [...remote].sort((a, b) => Number(!!a.recurrence_id) - Number(!!b.recurrence_id))) {
    const key = ridKey(ev.recurrence_id);
    const R = fieldsOf(ev);
    nextBase[key] = R;
    const B = base[key];
    const rh = remoteHlc(ev, c.now);
    const L = byKey.get(key);
    const m = ev.recurrence_id ? master : undefined;
    if (!L) {
      const dead = trashed.get(key);
      // removed here since the last download, unchanged there: the removal stands and goes out
      if (B && fieldsFor(!!ev.recurrence_id).every((n) => norm(R[n]) === norm(B[n]))) { dirty = true; continue; }
      if (ev.recurrence_id && !master) continue; // an override of a series removed here
      const cols = columnsOf(ev);
      let b;
      try { b = boundsOf((k) => cols[k]); } catch (e) { if (e instanceof CalCoreError) continue; throw e; }
      const hlc = Object.fromEntries(["uid", "series_id", "recurrence_id", "raw_ical", ...ownFields(ev)].map((n) => [n, rh]));
      if (dead) {
        await tx.update(events).set({ ...cols, ...b, rawIcal: ev.raw ?? null, deletedAt: null, restoredHlc: rh, hlc: { ...(dead.hlc as object), ...hlc },
          updatedAt: nowDate, seq: sql`nextval('change_seq')` }).where(eq(events.id, dead.id));
        if (!ev.recurrence_id) master = { ...dead, ...cols } as Row;
      } else {
        const id = randomUUID();
        await tx.insert(events).values({
          id, calendarId: c.calendarId, uid, seriesId: m?.id ?? null, recurrenceId: ev.recurrence_id ?? null, createdBy: c.ownerId,
          ...cols, ...b, rawIcal: ev.raw ?? null, hlc,
        } as any);
        if (!ev.recurrence_id) master = { id, ...cols } as unknown as Row;
      }
      changed = true;
      continue;
    }
    const set: Record<string, unknown> = {};
    const hlc: Record<string, string> = { ...(L.hlc as Record<string, string>) };
    for (const n of fieldsFor(!!ev.recurrence_id)) {
      const local = effective(L, m, n);
      const remoteChanged = B ? norm(R[n]) !== norm(B[n]) : norm(R[n]) !== norm(local);
      if (remoteChanged) {
        if (norm(R[n]) === norm(local)) continue; // both sides made the same change
        // untouched here since the last download: there is no conflict, so the change outside stands even when its
        // LAST-MODIFIED (or DTSTAMP) did not move; it then counts as made at the download
        const at = B && norm(local) === norm(B[n]) && hlc[n] && cmpHlc(rh, hlc[n]!) <= 0 ? `${c.now}.0000.caldav` : rh;
        if (!hlc[n] || cmpHlc(at, hlc[n]!) > 0) { set[ICS_FIELDS[n]] = R[n]; hlc[n] = at; } else dirty = true;
      } else if (norm(local) !== norm(R[n])) dirty = true; // changed here since the last download
    }
    if (ev.raw && ev.raw !== L.rawIcal) { set.rawIcal = ev.raw; hlc.raw_ical = rh; }
    if (Object.keys(set).length) {
      // an override's times are always its own; its rule fields are empty
      const merged = { ...L, ...set } as any;
      let b = {};
      try { b = boundsOf((k) => merged[k]); } catch (e) { if (!(e instanceof CalCoreError)) throw e; continue; }
      await tx.update(events).set({ ...set, ...b, hlc, updatedAt: nowDate, seq: sql`nextval('change_seq')` }).where(eq(events.id, L.id));
      if (!ev.recurrence_id) master = { ...L, ...set } as Row;
      changed = true;
    }
  }
  // local events of this object the server does not have
  const remoteKeys = new Set(remote.map((e) => ridKey(e.recurrence_id)));
  const gone: string[] = [];
  for (const [key, L] of byKey) {
    if (remoteKeys.has(key)) continue;
    if (base[key]) gone.push(L.id); // removed outside since the last download
    else dirty = true; // new here
  }
  if (gone.length) {
    await tx.update(events).set({ deletedAt: nowDate, deletedHlc: serverHlc(c.now), updatedAt: nowDate, seq: sql`nextval('change_seq')` })
      .where(inArray(events.id, gone));
    changed = true;
  }
  if (row) {
    await tx.update(caldavObjects).set({
      href: obj.href, uid, etag: obj.etag, base: nextBase, error: null,
      dirtyAt: dirty ? sql`coalesce(${caldavObjects.dirtyAt}, now())` : null,
    }).where(eq(caldavObjects.id, row.id));
  } else {
    await tx.insert(caldavObjects).values({ id: randomUUID(), calendarId: c.calendarId, href: obj.href, uid, etag: obj.etag, base: nextBase, dirtyAt: dirty ? nowDate : null });
  }
  return { changed, dirty };
}

/** An object removed on the server: its events go to the trash here, unless they changed here since (then they go back out). */
async function remoteGone(tx: any, c: Ctx, obj: typeof caldavObjects.$inferSelect): Promise<boolean> {
  if (obj.dirtyAt) {
    await tx.update(caldavObjects).set({ etag: null, base: {} }).where(eq(caldavObjects.id, obj.id));
    return false;
  }
  const nowDate = new Date(c.now);
  const r = await tx.update(events).set({ deletedAt: nowDate, deletedHlc: serverHlc(c.now), updatedAt: nowDate, seq: sql`nextval('change_seq')` })
    .where(and(eq(events.calendarId, c.calendarId), eq(events.uid, obj.uid), isNull(events.deletedAt))).returning({ id: events.id });
  await tx.delete(caldavObjects).where(eq(caldavObjects.id, obj.id));
  return r.length > 0;
}

/** The local copy of an object as `.ics`, with what remio does not model kept from the downloaded original. */
async function objectIcs(db: Db, calendarId: string, uid: string, now: number) {
  const rows = await db.select().from(events).where(and(eq(events.calendarId, calendarId), eq(events.uid, uid), isNull(events.deletedAt)));
  if (!rows.length) return null;
  const master = rows.find((r) => !r.recurrenceId);
  const out = rows.filter((r) => !r.seriesId || master).map((r) => ({ ...toIcs(r, r.seriesId ? master : undefined, { busy: false, busyTitle: "" }), alarms: [], raw: r.rawIcal ?? undefined }));
  const ics = calCore.icsWrite({ now: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"), events: out, object: true });
  const base: Base = {};
  for (const r of rows) base[ridKey(r.recurrenceId)] = Object.fromEntries(fieldsFor(!!r.seriesId).map((n) => [n, effective(r, r.seriesId ? master : undefined, n)]));
  return { ics, base };
}

/** Writes one object with a local change out: PUT or DELETE with If-Match, a merge and one more try on 412. */
async function pushObject(db: Db, d: Dav, c: Ctx, id: string): Promise<{ changed: boolean }> {
  let changed = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const [o] = await db.select().from(caldavObjects).where(eq(caldavObjects.id, id));
    if (!o?.dirtyAt) return { changed };
    const started = new Date();
    const local = await objectIcs(db, c.calendarId, o.uid, Date.now());
    try {
      if (!local) {
        if (o.etag) await deleteObject(d, o.href, o.etag);
        await db.delete(caldavObjects).where(and(eq(caldavObjects.id, o.id), sql`${caldavObjects.dirtyAt} <= ${started}`));
        return { changed };
      }
      const etag = await putObject(d, o.href, local.ics, o.etag);
      // a change that came in during the write waits for the next round
      await db.update(caldavObjects).set({
        etag, base: local.base, error: null,
        dirtyAt: sql`case when ${caldavObjects.dirtyAt} > ${started} then ${caldavObjects.dirtyAt} else null end`,
      }).where(eq(caldavObjects.id, o.id));
      return { changed };
    } catch (e) {
      if (!(e instanceof CalDavError) || e.code !== "precondition" || attempt > 0) throw e;
      // changed on the server meanwhile: take its version, merge, and try again with its ETag
      const fresh = await getObject(d, o.href);
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(2)`);
        if (fresh) changed = (await mergeObject(tx, c, fresh)).changed || changed;
        else await tx.update(caldavObjects).set({ etag: null, base: {} }).where(eq(caldavObjects.id, o.id));
      });
    }
  }
  return { changed };
}

/** Stamps how the last sync went on the calendar record, so every member sees it. */
async function stamp(tx: any, calendarId: string, error: string | null, at: Date) {
  const h = serverHlc();
  await tx.execute(sql`update calendars set sync_error = ${error},
      synced_at = case when ${error}::text is null then ${at} else synced_at end,
      seq = nextval('change_seq'), updated_at = now(), hlc = hlc || ${JSON.stringify({ sync_error: h, synced_at: h })}::jsonb
    where id = ${calendarId} and (sync_error is distinct from ${error} or ${error}::text is null)`);
}

/** One round for one collection: download what changed, merge, write local changes out. Returns whether events changed. */
export async function syncCollection(db: Db, deps: CalDavDeps, calendarId: string, o: { force?: boolean } = {}): Promise<boolean> {
  const [coll] = await db.select().from(caldavCollections).where(eq(caldavCollections.calendarId, calendarId));
  if (!coll) return false;
  const [cal] = await db.select().from(calendars).where(eq(calendars.id, calendarId));
  const [acc] = await db.select().from(caldavAccounts).where(eq(caldavAccounts.id, coll.accountId));
  if (!cal || cal.deletedAt || !acc) return false;
  const settings = await calendarSettings(db);
  const interval = Math.max(settings.refreshMinMin, cal.refreshMin ?? DEFAULT_INTERVAL_MIN);
  const d: Dav = { t: deps.transport, creds: openCreds(deps.box, acc.credEnc), maxBytes: settings.importMaxMb * 1024 * 1024 };
  const c: Ctx = { calendarId, ownerId: cal.ownerId, now: Date.now() };
  let changed = false;
  try {
    const pending = await db.select({ id: caldavObjects.id }).from(caldavObjects)
      .where(and(eq(caldavObjects.calendarId, calendarId), isNotNull(caldavObjects.dirtyAt)));
    const ctag = await ctagOf(d, coll.url);
    if (o.force || !ctag || ctag !== coll.ctag) {
      const remote = await listObjects(d, coll.url);
      const known = await db.select().from(caldavObjects).where(eq(caldavObjects.calendarId, calendarId));
      const byHref = new Map(known.map((k) => [k.href, k]));
      const want = [...remote].filter(([href, etag]) => !etag || byHref.get(href)?.etag !== etag).map(([href]) => href);
      const fetched = await getObjects(d, coll.url, want);
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(2)`); // assigns seq like every sync write
        for (const obj of fetched) {
          const r = await mergeObject(tx, { ...c, now: Date.now() }, obj);
          changed ||= r.changed;
          if (r.error) await tx.update(caldavObjects).set({ error: r.error }).where(and(eq(caldavObjects.calendarId, calendarId), eq(caldavObjects.href, obj.href)));
        }
        // on the server before, not there now
        for (const k of known) if (k.etag && !remote.has(k.href)) changed = (await remoteGone(tx, c, k)) || changed;
      });
    }
    for (const p of await db.select({ id: caldavObjects.id }).from(caldavObjects)
      .where(and(eq(caldavObjects.calendarId, calendarId), isNotNull(caldavObjects.dirtyAt)))) {
      changed = (await pushObject(db, d, c, p.id)).changed || changed;
    }
    const after = pending.length ? await ctagOf(d, coll.url) : ctag;
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      await stamp(tx, calendarId, null, new Date());
      await tx.update(caldavCollections).set({ ctag: after, failures: 0, nextSyncAt: new Date(Date.now() + interval * 60_000) })
        .where(eq(caldavCollections.calendarId, calendarId));
      await tx.update(caldavAccounts).set({ error: null }).where(and(eq(caldavAccounts.id, acc.id), isNotNull(caldavAccounts.error)));
    });
    return changed;
  } catch (e) {
    const code = e instanceof CalDavError ? e.code : "internal";
    const failures = coll.failures + 1;
    const wait = Math.min(MAX_BACKOFF_MIN, interval * 2 ** Math.min(failures - 1, 10));
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      await stamp(tx, calendarId, code, new Date());
      await tx.update(caldavCollections).set({ failures, nextSyncAt: new Date(Date.now() + wait * 60_000) }).where(eq(caldavCollections.calendarId, calendarId));
      if (code === "auth") await tx.update(caldavAccounts).set({ error: code }).where(eq(caldavAccounts.id, acc.id));
    });
    if (!(e instanceof CalDavError)) throw e;
    return true; // the error itself is news for the clients
  }
}

/**
 * Marks the object of an event changed by a device for writing out (from the push of the sync engine, in its
 * transaction) and brings the collection's next round forward. A new event gets a new object name.
 */
export async function markCalDavChange(tx: any, calendarId: string, uid: string) {
  await tx.execute(sql`insert into caldav_objects (id, calendar_id, href, uid, dirty_at)
    select ${randomUUID()}, c.calendar_id, c.url || ${randomUUID() + ".ics"}, ${uid}, now() from caldav_collections c where c.calendar_id = ${calendarId}
    on conflict (calendar_id, uid) do update set dirty_at = coalesce(caldav_objects.dirty_at, now())`);
  await tx.execute(sql`update caldav_collections set next_sync_at = least(next_sync_at, now() + interval '5 seconds') where calendar_id = ${calendarId}`);
}

/** The job: a few due collections per tick. Does nothing while an admin keeps external calendars off. */
export async function syncDue(db: Db, deps: CalDavDeps, notifier: Notifier, o: { limit?: number } = {}) {
  if (!(await calendarSettings(db)).external) return 0;
  const due = (await db.execute(sql`update caldav_collections set next_sync_at = now() + interval '10 minutes'
    where calendar_id in (select c.calendar_id from caldav_collections c join calendars k on k.id = c.calendar_id
      where c.next_sync_at <= now() and k.deleted_at is null order by c.next_sync_at limit ${o.limit ?? 5} for update of c skip locked)
    returning calendar_id`)).rows as { calendar_id: string }[];
  for (const { calendar_id } of due) {
    if (await syncCollection(db, deps, calendar_id)) await notifier.afterWrite({ calendarIds: [calendar_id] }).catch(() => {});
  }
  return due.length;
}
