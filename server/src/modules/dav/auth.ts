import { and, eq, isNull, sql } from "drizzle-orm";
import { createHash, randomInt, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { calendarSettings } from "../calendar/settings.js";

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

export function throttled(ip: string, now = Date.now()) {
  const f = failures.get(ip);
  return !!f && now - f.since < FAIL_WINDOW_MS && f.n >= FAIL_MAX;
}
function failed(ip: string, now = Date.now()) {
  const f = failures.get(ip);
  if (!f || now - f.since >= FAIL_WINDOW_MS) failures.set(ip, { n: 1, since: now });
  else f.n++;
  if (failures.size > 10_000) for (const [k, v] of failures) if (now - v.since >= FAIL_WINDOW_MS) failures.delete(k);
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
      enabled: s.caldavServer, username: u?.email ?? req.auth.userId, server_url: `${o.config.PUBLIC_URL.replace(/\/$/, "")}/dav/`,
      items: rows.map((d) => ({ id: d.id, name: d.name, created_at: d.signedInAt, last_used_at: d.lastSyncAt })),
    };
  });

  app.post("/me/app-passwords", pre, async (req, reply) => {
    const b = createBody.parse(req.body);
    const s = await calendarSettings(db);
    if (!s.caldavServer) throw new ApiError(403, "caldav_disabled");
    const { password, hash } = newAppPassword();
    const id = randomUUID();
    const created = await db.transaction(async (tx) => {
      // one at a time per account, so the limit holds under parallel requests
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app-passwords:${req.auth.userId}`}))`);
      const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(devices).where(mine(req.auth.userId));
      if ((n?.n ?? 0) >= APP_PASSWORDS_MAX) return false;
      await tx.insert(devices).values({
        id, userId: req.auth.userId, name: b.name, platform: "caldav", appVersion: null, appPasswordHash: hash, signedInAt: new Date(),
      });
      return true;
    });
    if (!created) throw new ApiError(409, "limit_reached");
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.auth.userId));
    reply.header("cache-control", "no-store");
    return reply.code(201).send({
      id, name: b.name, password, username: u?.email ?? req.auth.userId, server_url: `${o.config.PUBLIC_URL.replace(/\/$/, "")}/dav/`,
    });
  });

  app.delete("/me/app-passwords/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const rows = await db.update(devices).set({ revokedAt: new Date(), appPasswordHash: null })
      .where(and(eq(devices.id, id), mine(req.auth.userId))).returning({ id: devices.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    return reply.code(204).send();
  });
}
