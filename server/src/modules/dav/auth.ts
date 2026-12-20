import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { davProfileLinks, devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { calendarSettings } from "../calendar/settings.js";
import { appleProfile } from "./profile.js";

/**
 * App passwords for calendar apps (D-105). Each one is a device of the account (platform `caldav`), so revoking
 * it, signing out everywhere and deleting the account end it like any session. The password is shown once; the
 * server keeps its sha256 only, which is enough for 120 random bits and cheap on every CalDAV request.
 */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i: it may be typed by hand
const GROUPS = 6, GROUP = 4; // 24 characters, about 119 bits
export const APP_PASSWORDS_MAX = 20;
const USED_EVERY_MS = 5 * 60_000;

/** Dashes and spaces do not count, so a password typed without them still works. */
const normalize = (pw: string) => pw.toLowerCase().replace(/[\s-]/g, "");
const hashOf = (pw: string) => createHash("sha256").update(`remio-app-password:${normalize(pw)}`).digest("hex");

export function newAppPassword(): { password: string; hash: string } {
  const groups: string[] = [];
  for (let g = 0; g < GROUPS; g++) {
    let s = "";
    for (let i = 0; i < GROUP; i++) s += ALPHABET[randomInt(ALPHABET.length)];
    groups.push(s);
  }
  const password = groups.join("-");
  return { password, hash: hashOf(password) };
}

export type DavAuth = { userId: string; deviceId: string; email: string | null; name: string; locale: "cs" | "en"; allDayTime: string };

/** Failed attempts per client address: the secret cannot be guessed, this only keeps the hashing and the database calm. */
const failures = new Map<string, { n: number; since: number }>();
const FAIL_WINDOW_MS = 15 * 60_000, FAIL_MAX = 30;

const FAIL_KEYS = 10_000;

/** An IPv6 client usually holds a whole /64, so the address counts by its first four groups. */
export function clientKey(ip: string): string {
  if (!ip.includes(":") || /^::ffff:\d/i.test(ip)) return ip.replace(/^::ffff:/i, "");
  const [head = "", tail = ""] = ip.toLowerCase().split("%")[0]!.split("::");
  const h = head ? head.split(":") : [], t = ip.includes("::") && tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

export function throttled(ip: string, now = Date.now()) {
  const f = failures.get(clientKey(ip));
  return !!f && now - f.since < FAIL_WINDOW_MS && f.n >= FAIL_MAX;
}
function failed(ip: string, now = Date.now()) {
  const key = clientKey(ip);
  const f = failures.get(key);
  if (!f || now - f.since >= FAIL_WINDOW_MS) {
    // newest last, so the oldest go first when the map is full; it never grows past its limit
    failures.delete(key);
    failures.set(key, { n: 1, since: now });
    for (const k of failures.keys()) { if (failures.size <= FAIL_KEYS) break; failures.delete(k); }
  } else f.n++;
}
export const resetFailures = () => failures.clear();

/**
 * The account behind a Basic header: the user name is the account's email or its id, the password an app
 * password. Null for anything else, the account's own password included.
 */
export async function davUser(db: Db, header: string | undefined, ip: string): Promise<DavAuth | null> {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header ?? "");
  if (!m) return null;
  const decoded = Buffer.from(m[1]!, "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) { failed(ip); return null; }
  const login = decoded.slice(0, colon).trim().toLowerCase(), pw = decoded.slice(colon + 1);
  if (!login || pw.length < 8 || pw.length > 100) { failed(ip); return null; }
  const [row] = await db.select({
    deviceId: devices.id, userId: users.id, email: users.email, name: users.displayName, status: users.status,
    prefs: users.prefs, revokedAt: devices.revokedAt, usedAt: devices.lastSyncAt,
  }).from(devices).innerJoin(users, eq(users.id, devices.userId))
    .where(and(eq(devices.appPasswordHash, hashOf(pw)), eq(devices.platform, "caldav")));
  if (!row || row.revokedAt || row.status !== "active" || (login !== row.userId && login !== row.email?.toLowerCase())) {
    failed(ip);
    return null;
  }
  if (!row.usedAt || Date.now() - row.usedAt.getTime() > USED_EVERY_MS) {
    await db.update(devices).set({ lastSyncAt: new Date() }).where(eq(devices.id, row.deviceId));
  }
  const prefs = (row.prefs ?? {}) as { locale?: string; all_day_time?: string };
  return {
    userId: row.userId, deviceId: row.deviceId, email: row.email, name: row.name,
    locale: prefs.locale === "en" ? "en" : "cs", allDayTime: /^\d{2}:\d{2}$/.test(prefs.all_day_time ?? "") ? prefs.all_day_time! : "09:00",
  };
}

const PROFILE_LINK_MS = 10 * 60_000, PROFILE_LINKS_MAX = 5;
const linkHash = (token: string) => createHash("sha256").update(`remio-dav-profile:${token}`).digest("hex");

const createBody = z.object({ name: z.string().trim().min(1).max(100) }).strict();

/** Managing app passwords, signed in as usual (web, apps). */
export function appPasswordRoutes(app: FastifyInstance, o: { db: Db; config: Config; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  const mine = (userId: string) => and(eq(devices.userId, userId), eq(devices.platform, "caldav"), isNull(devices.revokedAt));

  app.get("/me/app-passwords", pre, async (req) => {
    const rows = await db.select().from(devices).where(mine(req.auth.userId)).orderBy(devices.signedInAt);
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.auth.userId));
    const s = await calendarSettings(db);
    return {
      enabled: s.caldavServer, username: u?.email ?? req.auth.userId, server_url: serverUrl(),
      items: rows.map((d) => ({ id: d.id, name: d.name, created_at: d.signedInAt, last_used_at: d.lastSyncAt })),
    };
  });

  /** A new app password of the account, or null when it has the most it may. */
  async function create(userId: string, name: string): Promise<{ id: string; password: string } | null> {
    const { password, hash } = newAppPassword();
    const id = randomUUID();
    const created = await db.transaction(async (tx) => {
      // one at a time per account, so the limit holds under parallel requests
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app-passwords:${userId}`}))`);
      const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(devices).where(mine(userId));
      if ((n?.n ?? 0) >= APP_PASSWORDS_MAX) return false;
      await tx.insert(devices).values({
        id, userId, name, platform: "caldav", appVersion: null, appPasswordHash: hash, signedInAt: new Date(),
      });
      return true;
    });
    return created ? { id, password } : null;
  }
  const serverUrl = () => `${o.config.PUBLIC_URL.replace(/\/$/, "")}/dav/`;

  app.post("/me/app-passwords", pre, async (req, reply) => {
    const b = createBody.parse(req.body);
    const s = await calendarSettings(db);
    if (!s.caldavServer) throw new ApiError(403, "caldav_disabled");
    const made = await create(req.auth.userId, b.name);
    if (!made) throw new ApiError(409, "limit_reached");
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.auth.userId));
    reply.header("cache-control", "no-store");
    return reply.code(201).send({ id: made.id, name: b.name, password: made.password, username: u?.email ?? req.auth.userId, server_url: serverUrl() });
  });

  /**
   * A one-time link to an Apple configuration profile that sets up the calendar account (D-106). The link is the
   * secret: valid for ten minutes and one download, and only then is the app password made, so no password is kept.
   */
  app.post("/me/app-passwords/profile", pre, async (req, reply) => {
    const b = createBody.parse(req.body);
    const s = await calendarSettings(db);
    if (!s.caldavServer) throw new ApiError(403, "caldav_disabled");
    const userId = req.auth.userId;
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(devices).where(mine(userId));
    if ((n?.n ?? 0) >= APP_PASSWORDS_MAX) throw new ApiError(409, "limit_reached");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + PROFILE_LINK_MS);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app-passwords:${userId}`}))`);
      await tx.delete(davProfileLinks).where(and(eq(davProfileLinks.userId, userId), lt(davProfileLinks.expiresAt, new Date())));
      const [p] = await tx.select({ n: sql<number>`count(*)::int` }).from(davProfileLinks).where(eq(davProfileLinks.userId, userId));
      if ((p?.n ?? 0) >= PROFILE_LINKS_MAX) throw new ApiError(429, "too_many_links");
      await tx.insert(davProfileLinks).values({ tokenHash: linkHash(token), userId, name: b.name, expiresAt });
    });
    reply.header("cache-control", "no-store");
    return reply.code(201).send({
      url: `${o.config.PUBLIC_URL.replace(/\/$/, "")}/api/v1/app-passwords/profile/${token}`, expires_at: expiresAt.toISOString(),
    });
  });

  /** The profile itself: opened in Safari or a browser, so it carries no sign-in; the link is spent on the first try. */
  app.get("/app-passwords/profile/:token", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer");
    const token = (req.params as { token?: string }).token ?? "";
    const gone = () => reply.code(410).type("text/plain; charset=utf-8").send("This link has expired or was already used. Make a new one in remio.\n");
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return gone();
    const [link] = await db.delete(davProfileLinks)
      .where(and(eq(davProfileLinks.tokenHash, linkHash(token)), gt(davProfileLinks.expiresAt, new Date())))
      .returning();
    if (!link) return gone();
    const [u] = await db.select({ email: users.email, status: users.status, prefs: users.prefs }).from(users).where(eq(users.id, link.userId));
    if (!u || u.status !== "active" || !(await calendarSettings(db)).caldavServer) return gone();
    const made = await create(link.userId, link.name);
    if (!made) return reply.code(409).type("text/plain; charset=utf-8").send("The account already has the most app passwords it may. Revoke one in remio.\n");
    const locale = (u.prefs as { locale?: string } | null)?.locale === "en" ? "en" : "cs";
    return reply.code(200)
      .type("application/x-apple-aspen-config")
      .header("content-disposition", 'attachment; filename="remio-calendar.mobileconfig"')
      .send(appleProfile({
        publicUrl: o.config.PUBLIC_URL, userId: link.userId, username: u.email ?? link.userId,
        password: made.password, deviceId: made.id, name: link.name, locale,
      }));
  });

  app.delete("/me/app-passwords/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const rows = await db.update(devices).set({ revokedAt: new Date(), appPasswordHash: null })
      .where(and(eq(devices.id, id), mine(req.auth.userId))).returning({ id: devices.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    return reply.code(204).send();
  });
}
