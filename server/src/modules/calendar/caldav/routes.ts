import { and, count, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../../db/index.js";
import { caldavAccounts, caldavCollections, caldavObjects, calendarMembers, calendars } from "../../../db/schema.js";
import { ApiError } from "../../../lib/errors.js";
import { serverHlc } from "../../../lib/hlc.js";
import { calendarRole } from "../../sync/engine.js";
import type { Notifier } from "../../sync/notifier.js";
import { calendarSettings, REFRESH_RANGE } from "../settings.js";
import { discover, listCalendars, type Creds, type Dav } from "./client.js";
import { openCreds, sealCreds, syncCollection, type CalDavDeps } from "./sync.js";
import { CalDavError, normalizeDavUrl } from "./transport.js";

const DISCOVERY_MAX_BYTES = 2 * 1024 * 1024;
const MAX_ACCOUNTS = 10;
const hostOf = (url: string) => new URL(url).hostname;

/**
 * Connecting CalDAV accounts and their calendars (D-093). The password (an app password) is checked by discovery
 * before anything is stored, stored encrypted (D-100) and never returned.
 */
export function caldavRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any; deps: CalDavDeps; rateMax: number }) {
  const { db, deps } = o;
  const pre = { preHandler: o.authenticate };
  const limited = { ...pre, config: { rateLimit: { max: o.rateMax, timeWindow: "1 minute" } } };
  const params = z.object({ accountId: z.string().uuid() });
  const creds = z.object({ username: z.string().min(1).max(500), password: z.string().min(1).max(1000) });
  const dav = (c: Creds): Dav => ({ t: deps.transport, creds: c, maxBytes: DISCOVERY_MAX_BYTES });
  const notify = (req: any, ids: string[]) =>
    void o.notifier.afterWrite({ calendarIds: ids, origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
  const fail = (e: unknown): never => {
    if (e instanceof CalDavError) {
      const status = e.code === "invalid_url" ? 400 : e.code === "auth" ? 401 : 422;
      throw new ApiError(status, `caldav_${e.code}`, e.message);
    }
    throw e;
  };
  const enabled = async () => {
    const s = await calendarSettings(db);
    if (!s.external) throw new ApiError(409, "external_disabled", "the administrator turned external calendars off");
    return s;
  };
  const account = async (id: string, userId: string) => {
    const [a] = await db.select().from(caldavAccounts).where(and(eq(caldavAccounts.id, id), eq(caldavAccounts.userId, userId)));
    if (!a) throw new ApiError(404, "not_found");
    return a;
  };
  const accountOut = async (a: typeof caldavAccounts.$inferSelect) => {
    const cals = await db.select({ id: calendars.id, name: calendars.name, url: caldavCollections.url, error: calendars.syncError, synced_at: calendars.syncedAt })
      .from(caldavCollections).innerJoin(calendars, eq(calendars.id, caldavCollections.calendarId))
      .where(and(eq(caldavCollections.accountId, a.id), isNull(calendars.deletedAt)));
    return {
      id: a.id, url: a.url, host: hostOf(a.homeUrl), username: openCreds(deps.box, a.credEnc).username, error: a.error,
      calendars: cals.map((c) => ({ calendar_id: c.id, name: c.name, url: c.url, error: c.error, synced_at: c.synced_at })),
    };
  };

  app.get("/calendars/caldav/accounts", pre, async (req) => {
    const rows = await db.select().from(caldavAccounts).where(eq(caldavAccounts.userId, req.auth.userId)).orderBy(caldavAccounts.createdAt);
    return Promise.all(rows.map(accountOut));
  });

  /** Signs in, finds the calendars and stores the account; the calendars are connected one by one. */
  app.post("/calendars/caldav/accounts", limited, async (req, reply) => {
    const b = creds.extend({ url: z.string().min(1).max(2048) }).strict().parse(req.body);
    const userId = req.auth.userId;
    await enabled();
    const [{ n }] = await db.select({ n: count() }).from(caldavAccounts).where(eq(caldavAccounts.userId, userId)) as [{ n: number }];
    if (n >= MAX_ACCOUNTS) throw new ApiError(409, "caldav_limit", `at most ${MAX_ACCOUNTS} accounts`);
    let url = "";
    try { url = normalizeDavUrl(b.url); } catch (e) { fail(e); }
    const c = { username: b.username, password: b.password };
    let found!: Awaited<ReturnType<typeof discover>>;
    try { found = await discover(dav(c), url); } catch (e) { fail(e); }
    for (const a of await db.select().from(caldavAccounts).where(and(eq(caldavAccounts.userId, userId), eq(caldavAccounts.homeUrl, found.homeUrl)))) {
      if (openCreds(deps.box, a.credEnc).username === b.username) throw new ApiError(409, "caldav_exists", "this account is connected already");
    }
    const [a] = await db.insert(caldavAccounts).values({ id: randomUUID(), userId, url, homeUrl: found.homeUrl, credEnc: sealCreds(deps.box, c) }).returning();
    return reply.code(201).send({
      ...(await accountOut(a!)),
      remote: found.calendars.map((x) => ({ url: x.url, name: x.name, color: x.color, read_only: x.readOnly, connected: false })),
    });
  });

  /** The calendars on the server right now, marked when connected. */
  app.get("/calendars/caldav/accounts/:accountId/remote", limited, async (req) => {
    const { accountId } = params.parse(req.params);
    const a = await account(accountId, req.auth.userId);
    let list!: Awaited<ReturnType<typeof listCalendars>>;
    try { list = await listCalendars(dav(openCreds(deps.box, a.credEnc)), a.homeUrl); } catch (e) { fail(e); }
    const connected = new Set((await db.select({ url: caldavCollections.url }).from(caldavCollections)
      .innerJoin(calendars, eq(calendars.id, caldavCollections.calendarId))
      .where(and(eq(caldavCollections.accountId, a.id), isNull(calendars.deletedAt)))).map((r) => r.url));
    return list.map((x) => ({ url: x.url, name: x.name, color: x.color, read_only: x.readOnly, connected: connected.has(x.url) }));
  });

  /** A new password (or user name): checked first, then every calendar of the account syncs again. */
  app.patch("/calendars/caldav/accounts/:accountId", limited, async (req) => {
    const { accountId } = params.parse(req.params);
    const b = creds.partial().strict().parse(req.body);
    const a = await account(accountId, req.auth.userId);
    const c = { ...openCreds(deps.box, a.credEnc), ...b };
    try { await listCalendars(dav(c), a.homeUrl); } catch (e) { fail(e); }
    await db.update(caldavAccounts).set({ credEnc: sealCreds(deps.box, c), error: null, updatedAt: new Date() }).where(eq(caldavAccounts.id, a.id));
    await db.update(caldavCollections).set({ nextSyncAt: new Date(), failures: 0 }).where(eq(caldavCollections.accountId, a.id));
    return accountOut((await db.select().from(caldavAccounts).where(eq(caldavAccounts.id, a.id)))[0]!);
  });

  /** Disconnects the account: its calendars go to the trash (members too), nothing changes on the server. */
  app.delete("/calendars/caldav/accounts/:accountId", pre, async (req, reply) => {
    const { accountId } = params.parse(req.params);
    const a = await account(accountId, req.auth.userId);
    const ids = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      return disconnectAccounts(tx, [a.id]);
    });
    notify(req, ids);
    return reply.code(204).send();
  });

  /** Connects one calendar of the account: a remio calendar of kind `caldav`, filled right away. */
  app.post("/calendars/caldav/accounts/:accountId/calendars", limited, async (req, reply) => {
    const { accountId } = params.parse(req.params);
    const b = z.object({
      url: z.string().min(1).max(2048), name: z.string().trim().min(1).max(200).optional(), color: z.string().max(32).optional(),
      refresh_min: z.number().int().min(REFRESH_RANGE.min).max(REFRESH_RANGE.max).optional(),
    }).strict().parse(req.body);
    const userId = req.auth.userId;
    const settings = await enabled();
    const a = await account(accountId, userId);
    const [{ n }] = await db.select({ n: count() }).from(calendars)
      .where(and(eq(calendars.ownerId, userId), inArray(calendars.kind, ["subscription", "caldav"]), isNull(calendars.deletedAt))) as [{ n: number }];
    if (n >= settings.subscriptionsMax) throw new ApiError(409, "subscription_limit", `at most ${settings.subscriptionsMax} external calendars`);
    if (b.refresh_min && b.refresh_min < settings.refreshMinMin) throw new ApiError(400, "validation", `sync at most every ${settings.refreshMinMin} minutes`);
    // only a calendar the server lists for this account: the address is never taken from the request alone
    let list!: Awaited<ReturnType<typeof listCalendars>>;
    try { list = await listCalendars(dav(openCreds(deps.box, a.credEnc)), a.homeUrl); } catch (e) { fail(e); }
    const remote = list.find((x) => x.url === b.url);
    if (!remote) throw new ApiError(404, "not_found", "no such calendar in the account");
    const [dup] = await db.select({ id: calendars.id }).from(caldavCollections).innerJoin(calendars, eq(calendars.id, caldavCollections.calendarId))
      .where(and(eq(caldavCollections.accountId, a.id), eq(caldavCollections.url, remote.url), isNull(calendars.deletedAt)));
    if (dup) throw new ApiError(409, "caldav_connected", "this calendar is connected already");

    const calendarId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const [{ last }] = await tx.select({ last: max(calendarMembers.position) }).from(calendarMembers)
        .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt))) as [{ last: string | null }];
      const position = `${last ?? "a0"}V`;
      const s = serverHlc();
      await tx.insert(calendars).values({
        id: calendarId, ownerId: userId, name: b.name ?? remote.name, color: b.color ?? remote.color ?? "#6b7785",
        icon: "calendar-event", position, kind: "caldav", refreshMin: b.refresh_min ?? null,
        hlc: { name: s, color: s, icon: s, position: s, kind: s, refresh_min: s, synced_at: s, sync_error: s },
      });
      await tx.insert(calendarMembers).values({
        id: randomUUID(), calendarId, userId, role: "owner", position,
        hlc: { user_id: s, role: s, position: s, joined_at: s, hidden: s, color: s, default_alarms: s, notify_changes: s },
      });
      await tx.insert(caldavCollections).values({ calendarId, accountId: a.id, url: remote.url });
    });
    await syncCollection(db, deps, calendarId, { force: true });
    notify(req, [calendarId]);
    const [c] = await db.select({ error: calendars.syncError }).from(calendars).where(eq(calendars.id, calendarId));
    return reply.code(201).send({ calendar_id: calendarId, error: c?.error ?? null });
  });

  /** State of a connected calendar for its members: the account's host, changes waiting to go out, the last error. */
  app.get("/calendars/:calendarId/caldav", pre, async (req) => {
    const { calendarId } = z.object({ calendarId: z.string().uuid() }).parse(req.params);
    const role = await calendarRole(db, calendarId, req.auth.userId);
    const [x] = await db.select().from(caldavCollections).innerJoin(caldavAccounts, eq(caldavAccounts.id, caldavCollections.accountId))
      .innerJoin(calendars, eq(calendars.id, caldavCollections.calendarId)).where(eq(caldavCollections.calendarId, calendarId));
    if (!role || !x || x.calendars.deletedAt) throw new ApiError(404, "not_found");
    const [{ n }] = await db.select({ n: count() }).from(caldavObjects)
      .where(and(eq(caldavObjects.calendarId, calendarId), isNotNull(caldavObjects.dirtyAt))) as [{ n: number }];
    return {
      host: hostOf(x.caldav_accounts.homeUrl), account_id: role === "owner" ? x.caldav_accounts.id : null,
      pending: n, error: x.calendars.syncError, synced_at: x.calendars.syncedAt, next_sync_at: x.caldav_collections.nextSyncAt,
      refresh_min: x.calendars.refreshMin ?? 15,
    };
  });

  /** "Sync now" for members who may write: at most once a minute. */
  app.post("/calendars/:calendarId/caldav/sync", limited, async (req) => {
    const { calendarId } = z.object({ calendarId: z.string().uuid() }).parse(req.params);
    const role = await calendarRole(db, calendarId, req.auth.userId);
    if (role !== "owner" && role !== "write") throw new ApiError(role ? 403 : 404, role ? "forbidden" : "not_found");
    await enabled();
    const [cal] = await db.select().from(calendars).where(eq(calendars.id, calendarId));
    if (!cal || cal.kind !== "caldav" || cal.deletedAt) throw new ApiError(409, "not_caldav");
    if (!cal.syncedAt || Date.now() - cal.syncedAt.getTime() >= 60_000 || cal.syncError) {
      if (await syncCollection(db, deps, calendarId, { force: true })) notify(req, [calendarId]);
    }
    const [c] = await db.select({ error: calendars.syncError, synced_at: calendars.syncedAt }).from(calendars).where(eq(calendars.id, calendarId));
    return c;
  });
}

/**
 * Removes accounts: their calendars go to the trash for every member (the purge takes them after 30 days) and the
 * credentials, collections and object states go now. Returns the calendars to tell clients about.
 */
export async function disconnectAccounts(tx: any, accountIds: string[]): Promise<string[]> {
  if (!accountIds.length) return [];
  const ids = sql.join(accountIds.map((a) => sql`${a}::uuid`), sql`, `);
  const s = serverHlc();
  const cals = (await tx.execute(sql`update calendars set deleted_at = coalesce(deleted_at, now()), deleted_hlc = coalesce(deleted_hlc, ${s}),
      seq = nextval('change_seq'), updated_at = now()
    where id in (select calendar_id from caldav_collections where account_id in (${ids})) returning id`)).rows.map((r: any) => r.id as string);
  await tx.execute(sql`delete from caldav_objects where calendar_id in (select calendar_id from caldav_collections where account_id in (${ids}))`);
  await tx.execute(sql`delete from caldav_collections where account_id in (${ids})`);
  await tx.execute(sql`delete from caldav_accounts where id in (${ids})`);
  return cals;
}
