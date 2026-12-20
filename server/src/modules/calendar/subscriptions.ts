import { and, count, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendars, calendarSources, events } from "../../db/schema.js";
import { calCore, CalCoreError, type IcsParsed, type IcsWarning } from "../../lib/cal-core.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import { keyedHash, type SecretBox } from "../../lib/secretbox.js";
import { bumpLinksOf } from "../links/access.js";
import { calendarRole } from "../sync/engine.js";
import type { Notifier } from "../sync/notifier.js";
import { FeedError, normalizeFeedUrl, type FeedFetcher } from "./fetch.js";
import { columnsOf, ICS_FIELD_NAMES, ICS_FIELDS } from "./fields.js";
import { bounds, keyOf, plan } from "./import.js";
import { calendarSettings, REFRESH_RANGE } from "./settings.js";

/**
 * Subscribed calendars (D-093, stage 2). The server downloads each address once for everyone who subscribes to it
 * (`calendar_sources`) and writes the events into every subscriber's own calendar of kind `subscription`, which is
 * read-only for everyone: push refuses its events, only personal alarms and the calendar's own name and colour change.
 * An event gone from the file goes to the trash, a changed one takes the new values with a server HLC.
 */
export type Subs = { fetcher: FeedFetcher; box: SecretBox; key: Buffer };

const CHUNK = 500;
/** How long a failing address waits at most before the next try. */
const MAX_BACKOFF_MIN = 24 * 60;
/** A calendar's `synced_at` is re-stamped without a change only this often, so an hourly feed does not re-send it. */
const RESTAMP_MS = 24 * 3600_000;
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

type Counts = { added: number; changed: number; removed: number };

/** Writes a parsed file into one subscription calendar. Runs under the sync lock; the caller notifies. */
export async function applyFeed(tx: any, calendarId: string, ownerId: string, parsed: IcsParsed): Promise<Counts & { warnings: IcsWarning[] }> {
  const { items, warnings } = await plan(tx, calendarId, parsed, ownerId, "owner");
  const s = serverHlc();
  const hlcOf = (names: string[]) => Object.fromEntries(names.map((n) => [n, s]));
  const now = new Date();
  const fit = (ev: (typeof items)[number]["ev"]) => {
    try { return bounds(ev); } catch (e) {
      if (!(e instanceof CalCoreError)) throw e;
      warnings.push({ uid: ev.uid, code: "invalid", message: e.message });
      return null;
    }
  };

  // every live event of the calendar, to find what left the file
  const live = await tx.select({ id: events.id, uid: events.uid, rid: events.recurrenceId }).from(events)
    .where(and(eq(events.calendarId, calendarId), isNull(events.deletedAt)));
  const inFile = new Set(items.map((i) => i.key));

  const ids = new Map<string, string>();
  for (const i of items) if (i.existing) ids.set(i.key, i.existing.id);
  const fresh = items.filter((i) => i.status === "new").sort((a, b) => Number(!!a.ev.recurrence_id) - Number(!!b.ev.recurrence_id));
  for (const i of fresh) ids.set(i.key, randomUUID());
  const rows = [];
  for (const i of fresh) {
    const b = fit(i.ev);
    if (!b) { inFile.delete(i.key); continue; }
    const seriesId = i.ev.recurrence_id ? ids.get(keyOf(i.ev.uid, null)) ?? null : null;
    rows.push({
      id: ids.get(i.key)!, calendarId, uid: i.ev.uid, seriesId, recurrenceId: i.ev.recurrence_id ?? null, createdBy: ownerId,
      ...columnsOf(i.ev), ...b, rawIcal: i.ev.raw ?? null,
      hlc: hlcOf(["uid", "series_id", "recurrence_id", "raw_ical", ...ICS_FIELD_NAMES]),
    });
  }
  for (let k = 0; k < rows.length; k += CHUNK) await tx.insert(events).values(rows.slice(k, k + CHUNK) as any);

  let changed = 0;
  for (const i of items.filter((x) => x.status === "changed")) {
    const b = fit(i.ev);
    if (!b) continue;
    const cols = columnsOf(i.ev);
    const set: Record<string, unknown> = {};
    for (const n of i.changed) set[ICS_FIELDS[n]] = cols[ICS_FIELDS[n]];
    await tx.update(events).set({
      ...set, ...b, rawIcal: i.ev.raw ?? null, updatedAt: now, seq: sql`nextval('change_seq')`,
      hlc: sql`${events.hlc} || ${JSON.stringify(hlcOf([...i.changed, "raw_ical"]))}::jsonb`,
    }).where(eq(events.id, i.existing!.id));
    if (i.changed.includes("private") && !i.existing!.seriesId) {
      const id = i.existing!.id;
      await tx.execute(sql`update events set seq = nextval('change_seq') where series_id = ${id} and deleted_at is null`);
      await bumpLinksOf(tx, sql`select id from events where id = ${id} or series_id = ${id}`);
    }
    changed++;
  }

  // gone from the file: to the trash, purged after 30 days like any deleted event (D-042)
  const gone = live.filter((r: any) => !inFile.has(keyOf(r.uid, r.rid))).map((r: any) => r.id as string);
  for (let k = 0; k < gone.length; k += CHUNK) {
    await tx.update(events).set({ deletedAt: now, deletedHlc: s, updatedAt: now, seq: sql`nextval('change_seq')` })
      .where(inArray(events.id, gone.slice(k, k + CHUNK)));
  }
  return { added: rows.length, changed, removed: gone.length, warnings };
}

/** Stamps how the last download of a subscription went on the calendar record itself, so every member sees it. */
async function stamp(tx: any, calendarIds: string[], o: { error: string | null; at: Date; force?: boolean }): Promise<string[]> {
  if (!calendarIds.length) return [];
  const h = serverHlc();
  // only when something a client shows changes: the error, or a day since the last stamp (or forced by new content)
  const due = o.force ? sql`true`
    : sql`(sync_error is distinct from ${o.error} or synced_at is null or synced_at < ${new Date(o.at.getTime() - RESTAMP_MS)})`;
  const r = await tx.execute(sql`update calendars set
      sync_error = ${o.error},
      synced_at = case when ${o.error}::text is null then ${o.at} else synced_at end,
      seq = nextval('change_seq'), updated_at = now(),
      hlc = hlc || ${JSON.stringify({ sync_error: h, synced_at: h })}::jsonb
    where id in (${sql.join(calendarIds.map((i) => sql`${i}::uuid`), sql`, `)}) and ${due} returning id`);
  return (r.rows as { id: string }[]).map((x) => x.id);
}

const parseFeed = (body: string) => {
  try {
    return calCore.icsParse(body);
  } catch (e) {
    if (e instanceof CalCoreError) throw new FeedError("not_ics", e.message);
    throw e;
  }
};

/** Downloads one source and writes it into its calendars. Returns the calendars that changed. */
export async function refreshSource(db: Db, subs: Subs, sourceId: string, o: { force?: boolean } = {}): Promise<string[]> {
  const settings = await calendarSettings(db);
  const [src] = await db.select().from(calendarSources).where(eq(calendarSources.id, sourceId));
  if (!src) return [];
  const cals = await db.select({ id: calendars.id, ownerId: calendars.ownerId, refreshMin: calendars.refreshMin }).from(calendars)
    .where(and(eq(calendars.sourceId, sourceId), isNull(calendars.deletedAt)));
  if (!cals.length) {
    // nobody subscribes now; a calendar in the trash may come back, so the source goes only when nothing points at it
    const [left] = await db.select({ n: count() }).from(calendars).where(eq(calendars.sourceId, sourceId));
    if (!left?.n) await db.delete(calendarSources).where(eq(calendarSources.id, sourceId));
    else await db.update(calendarSources).set({ nextFetchAt: new Date(Date.now() + MAX_BACKOFF_MIN * 60_000) }).where(eq(calendarSources.id, sourceId));
    return [];
  }
  const interval = Math.max(settings.refreshMinMin, Math.min(...cals.map((c) => c.refreshMin ?? REFRESH_RANGE.default)));
  const ids = cals.map((c) => c.id);
  const now = new Date();
  try {
    const url = subs.box.open(src.urlEnc);
    const r = await subs.fetcher(url, {
      etag: o.force ? null : src.etag, lastModified: o.force ? null : src.lastModified, maxBytes: settings.importMaxMb * 1024 * 1024,
    });
    const bodyHash = r.status === "ok" ? createHash("sha256").update(r.body).digest("hex") : src.bodyHash;
    const fresh = r.status === "ok" && (o.force || bodyHash !== src.bodyHash);
    const parsed = fresh ? parseFeed((r as { body: string }).body) : null;
    const changed = new Set<string>();
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`); // assigns seq like every sync write
      if (parsed) {
        for (const c of cals) {
          const n = await applyFeed(tx, c.id, c.ownerId, parsed);
          if (n.added || n.changed || n.removed) changed.add(c.id);
        }
      }
      for (const id of await stamp(tx, ids, { error: null, at: now, force: changed.size > 0 })) changed.add(id);
      await tx.update(calendarSources).set({
        fetchedAt: now, failures: 0, error: null, nextFetchAt: new Date(now.getTime() + interval * 60_000), bodyHash,
        ...(r.status === "ok" ? { etag: r.etag, lastModified: r.lastModified } : {}),
      }).where(eq(calendarSources.id, sourceId));
    });
    return [...changed];
  } catch (e) {
    const code = e instanceof FeedError ? e.code : "internal";
    const failures = src.failures + 1;
    const wait = Math.min(MAX_BACKOFF_MIN, interval * 2 ** Math.min(failures - 1, 10));
    const stamped = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const st = await stamp(tx, ids, { error: code, at: now });
      await tx.update(calendarSources).set({ failures, error: code, nextFetchAt: new Date(now.getTime() + wait * 60_000) })
        .where(eq(calendarSources.id, sourceId));
      return st;
    });
    if (!(e instanceof FeedError)) throw e;
    return stamped;
  }
}

/** The job: downloads what is due, a few addresses at a time. Does nothing while an admin keeps subscriptions off. */
export async function refreshDue(db: Db, subs: Subs, notifier: Notifier, o: { limit?: number } = {}) {
  if (!(await calendarSettings(db)).external) return 0;
  // claim first, so a slow download is not picked again by the next tick
  const due = (await db.execute(sql`update calendar_sources set next_fetch_at = now() + interval '10 minutes'
    where id in (select id from calendar_sources where next_fetch_at <= now() order by next_fetch_at limit ${o.limit ?? 10} for update skip locked)
    returning id`)).rows as { id: string }[];
  for (const { id } of due) {
    const touched = await refreshSource(db, subs, id);
    if (touched.length) await notifier.afterWrite({ calendarIds: touched }).catch(() => {});
  }
  return due.length;
}

/** Subscribing, the owner's settings of a subscription, and refresh on demand. */
export function subscriptionRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any; subs: Subs; rateMax: number }) {
  const { db, subs } = o;
  const pre = { preHandler: o.authenticate };
  const params = z.object({ calendarId: z.string().uuid() });
  const refresh = z.number().int().min(REFRESH_RANGE.min).max(REFRESH_RANGE.max);
  const notify = (req: any, ids: string[]) =>
    void o.notifier.afterWrite({ calendarIds: ids, origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
  const fail = (e: unknown): never => {
    if (e instanceof FeedError) {
      throw new ApiError(e.code === "invalid_url" ? 400 : 422, e.code === "invalid_url" ? "invalid_url" : `feed_${e.code}`, e.message);
    }
    throw e;
  };
  const enabled = async () => {
    const s = await calendarSettings(db);
    if (!s.external) throw new ApiError(409, "external_disabled", "the administrator turned subscriptions off");
    return s;
  };

  /** One subscription of the caller, member or owner, with its source. */
  const subscription = async (calendarId: string, userId: string) => {
    const role = await calendarRole(db, calendarId, userId);
    const [c] = await db.select().from(calendars).where(eq(calendars.id, calendarId));
    if (!role || !c || c.deletedAt) throw new ApiError(404, "not_found");
    if (c.kind !== "subscription" || !c.sourceId) throw new ApiError(409, "not_subscription");
    const [src] = await db.select().from(calendarSources).where(eq(calendarSources.id, c.sourceId));
    return { role, c, src };
  };
  const out = (x: Awaited<ReturnType<typeof subscription>>, settings: { refreshMinMin: number }) => ({
    // the address may hold a secret: only the owner, who entered it, gets it back
    url: x.role === "owner" && x.src ? subs.box.open(x.src.urlEnc) : null,
    refresh_min: x.c.refreshMin ?? REFRESH_RANGE.default,
    refresh_min_min: settings.refreshMinMin,
    fetched_at: x.src?.fetchedAt ?? null,
    next_fetch_at: x.src?.nextFetchAt ?? null,
    error: x.c.syncError,
  });

  app.post("/calendars/subscriptions", { ...pre, config: { rateLimit: { max: o.rateMax, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = z.object({
      url: z.string().min(1).max(4096), name: z.string().trim().min(1).max(200).optional(), color: z.string().max(32).optional(),
      refresh_min: refresh.optional(),
    }).strict().parse(req.body);
    const userId = req.auth.userId;
    const settings = await enabled();
    const [{ n }] = await db.select({ n: count() }).from(calendars)
      .where(and(eq(calendars.ownerId, userId), eq(calendars.kind, "subscription"), isNull(calendars.deletedAt))) as [{ n: number }];
    if (n >= settings.subscriptionsMax) throw new ApiError(409, "subscription_limit", `at most ${settings.subscriptionsMax} subscriptions`);
    let url = "";
    try { url = normalizeFeedUrl(b.url); } catch (e) { fail(e); }
    if (b.refresh_min && b.refresh_min < settings.refreshMinMin) throw new ApiError(400, "validation", `refresh at most every ${settings.refreshMinMin} minutes`);

    // the first download now: a wrong address fails here, not silently in the job
    let parsed!: IcsParsed, got!: { etag: string | null; lastModified: string | null; body: string };
    try {
      const r = await subs.fetcher(url, { maxBytes: settings.importMaxMb * 1024 * 1024 });
      if (r.status !== "ok") throw new FeedError("http", "no content");
      got = r;
      parsed = parseFeed(r.body);
    } catch (e) { fail(e); }

    const hash = keyedHash(subs.key, url);
    const calendarId = randomUUID();
    const touched: string[] = [calendarId];
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const now = new Date();
      const [src] = await tx.insert(calendarSources).values({ id: randomUUID(), urlHash: hash, urlEnc: subs.box.seal(url) })
        .onConflictDoUpdate({ target: calendarSources.urlHash, set: { urlHash: hash } }).returning();
      const [{ last }] = await tx.select({ last: max(calendarMembers.position) }).from(calendarMembers)
        .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt))) as [{ last: string | null }];
      const position = `${last ?? "a0"}V`; // after the last one, as a fractional index
      const s = serverHlc();
      await tx.insert(calendars).values({
        id: calendarId, ownerId: userId, name: b.name ?? parsed.name?.slice(0, 200) ?? hostOf(url), color: b.color ?? parsed.color ?? "#6b7785",
        icon: "calendar-event", position, kind: "subscription", sourceId: src!.id, refreshMin: b.refresh_min ?? null, syncedAt: now,
        hlc: { name: s, color: s, icon: s, position: s, kind: s, refresh_min: s, synced_at: s, sync_error: s },
      });
      await tx.insert(calendarMembers).values({
        id: randomUUID(), calendarId, userId, role: "owner", position,
        // nothing rings for a subscribed calendar unless the user asks for it
        defaultAlarms: { timed: [], all_day: [] },
        hlc: { user_id: s, role: s, position: s, joined_at: s, hidden: s, color: s, default_alarms: s, notify_changes: s },
      });
      const counts = await applyFeed(tx, calendarId, userId, parsed);
      // the other subscribers of the same address get this download as well: the stored hash now stands for it
      const others = await tx.select({ id: calendars.id, ownerId: calendars.ownerId }).from(calendars)
        .where(and(eq(calendars.sourceId, src!.id), isNull(calendars.deletedAt), sql`${calendars.id} <> ${calendarId}`));
      for (const c of others) {
        const n = await applyFeed(tx, c.id, c.ownerId, parsed);
        if (n.added || n.changed || n.removed) touched.push(c.id);
      }
      for (const id of await stamp(tx, others.map((c) => c.id), { error: null, at: now })) touched.push(id);
      const bodyHash = createHash("sha256").update(got.body).digest("hex");
      // a new subscriber of a known address makes it fresh for everyone; the interval follows the most eager one
      const interval = Math.max(settings.refreshMinMin, b.refresh_min ?? REFRESH_RANGE.default);
      await tx.update(calendarSources).set({
        etag: got.etag, lastModified: got.lastModified, bodyHash, fetchedAt: now, failures: 0, error: null,
        nextFetchAt: sql`least(${calendarSources.nextFetchAt}, ${new Date(now.getTime() + interval * 60_000)})`,
      }).where(eq(calendarSources.id, src!.id));
      return counts;
    });
    notify(req, [...new Set(touched)]);
    return reply.code(201).send({
      calendar_id: calendarId, counts: { new: result.added }, warnings: result.warnings.slice(0, 100),
    });
  });

  app.get("/calendars/:calendarId/subscription", pre, async (req) => {
    const { calendarId } = params.parse(req.params);
    return out(await subscription(calendarId, req.auth.userId), await calendarSettings(db));
  });

  app.patch("/calendars/:calendarId/subscription", pre, async (req) => {
    const { calendarId } = params.parse(req.params);
    const b = z.object({ refresh_min: refresh }).strict().parse(req.body);
    const x = await subscription(calendarId, req.auth.userId);
    if (x.role !== "owner") throw new ApiError(403, "forbidden");
    const settings = await calendarSettings(db);
    if (b.refresh_min < settings.refreshMinMin) throw new ApiError(400, "validation", `refresh at most every ${settings.refreshMinMin} minutes`);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      await tx.update(calendars).set({
        refreshMin: b.refresh_min, seq: sql`nextval('change_seq')`, updatedAt: new Date(),
        hlc: sql`${calendars.hlc} || ${JSON.stringify({ refresh_min: serverHlc() })}::jsonb`,
      }).where(eq(calendars.id, calendarId));
      // a shorter interval applies from now, not after the old one runs out
      if (x.src?.fetchedAt) {
        await tx.update(calendarSources).set({
          nextFetchAt: sql`least(${calendarSources.nextFetchAt}, ${new Date(x.src.fetchedAt.getTime() + Math.max(settings.refreshMinMin, b.refresh_min) * 60_000)})`,
        }).where(eq(calendarSources.id, x.src.id));
      }
    });
    notify(req, [calendarId]);
    return out(await subscription(calendarId, req.auth.userId), settings);
  });

  /** "Refresh now" (owner): at most once a minute per address, whoever asks. */
  app.post("/calendars/:calendarId/subscription/refresh", { ...pre, config: { rateLimit: { max: o.rateMax, timeWindow: "1 minute" } } }, async (req) => {
    const { calendarId } = params.parse(req.params);
    const x = await subscription(calendarId, req.auth.userId);
    if (x.role !== "owner") throw new ApiError(403, "forbidden");
    const settings = await enabled();
    if (!x.src) throw new ApiError(409, "not_subscription");
    if (!x.src.fetchedAt || Date.now() - x.src.fetchedAt.getTime() >= 60_000) {
      const touched = await refreshSource(db, subs, x.src.id);
      if (touched.length) notify(req, touched);
    }
    return out(await subscription(calendarId, req.auth.userId), settings);
  });
}
