import { and, eq, isNull, sql } from "drizzle-orm";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Oidc } from "../../lib/oidc.js";
import type { Notifier } from "../sync/notifier.js";
import { AT_COOKIE, LOGIN_COOKIE, RT_COOKIE, cookie, parseCookies } from "../../lib/cookies.js";
import { ACCESS_TTL_S, newRefresh, parseRefresh, signAccess } from "../../lib/tokens.js";

export const platform = z.enum(["ios", "android", "macos", "windows", "web"]);
const tokenBody = z.object({
  code: z.string().min(1).max(2048),
  code_verifier: z.string().min(43).max(128),
  redirect_uri: z.string().url().max(2048),
  device: z.object({ name: z.string().min(1).max(100), platform, app_version: z.string().min(1).max(50) }),
});
const refreshBody = z.object({ refresh_token: z.string().min(1).max(512) });

type Identity = { sub: string; name: string };
type DeviceInfo = z.infer<typeof tokenBody>["device"];

/** Finds or creates the user (the first one becomes admin, D-017) and registers a new device with a refresh token. */
async function loginUser(db: Db, id: Identity, device: DeviceInfo) {
  const deviceId = randomUUID();
  const refresh = newRefresh(deviceId);
  const userId = await db.transaction(async (tx) => {
    // serialize first-login so exactly one user becomes admin
    await tx.execute(sql`select pg_advisory_xact_lock(1)`);
    const [existing] = await tx.select().from(users).where(eq(users.oidcSub, id.sub));
    let user = existing;
    if (!user) {
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from users`)).rows as [{ n: number }];
      [user] = await tx
        .insert(users)
        .values({ id: randomUUID(), oidcSub: id.sub, displayName: id.name, role: n === 0 ? "admin" : "user" })
        .returning();
    }
    if (user!.status !== "active") throw new ApiError(403, "blocked");
    await tx.update(users).set({ displayName: id.name, lastSeenAt: new Date() }).where(eq(users.id, user!.id));
    await tx.insert(devices).values({
      id: deviceId, userId: user!.id, name: device.name, platform: device.platform,
      appVersion: device.app_version, refreshTokenHash: refresh.hash,
    });
    return user!.id;
  });
  return { userId, deviceId, refresh: refresh.token };
}

const sameString = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
// only same-origin relative paths, never `//host` or `/\host`
const safeReturn = (r?: string) => (r && /^\/(?![/\\])[\w\-./?=&%#]*$/.test(r) ? r : "/");

export function authRoutes(app: FastifyInstance, o: { db: Db; config: Config; oidc: Oidc; notifier: Notifier; authenticate: any }) {
  const { db, config, oidc } = o;
  const limit = { config: { rateLimit: { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: "1 minute" } } };
  const secure = new URL(config.PUBLIC_URL).protocol === "https:";
  const callbackUrl = `${config.PUBLIC_URL.replace(/\/$/, "")}/api/v1/auth/web/callback`;
  const sign = (v: string) => createHmac("sha256", config.TOKEN_SIGNING_KEY).update(`login:${v}`).digest("base64url");
  const access = (userId: string, deviceId: string) => signAccess(config.TOKEN_SIGNING_KEY, userId, deviceId);
  const response = (userId: string, deviceId: string, refresh: string) => ({
    access_token: access(userId, deviceId),
    refresh_token: refresh,
    expires_in: ACCESS_TTL_S,
    device_id: deviceId,
    // server_hlc is added with the sync core (stage 3)
  });
  // Web sessions: tokens live only in HttpOnly cookies, never in JS (SERVER.md).
  const session = (maxAge: number, at: string, rt: string) => [
    cookie(AT_COOKIE, at, { maxAge, path: "/api", sameSite: "Strict", secure }),
    cookie(RT_COOKIE, rt, { maxAge: maxAge && 60 * 86400, path: "/api/v1/auth", sameSite: "Strict", secure }),
  ];
  const clearLogin = cookie(LOGIN_COOKIE, "", { maxAge: 0, path: "/api/v1/auth/web", sameSite: "Lax", secure });

  app.get("/auth/config", async () => ({
    issuer: config.OIDC_ISSUER,
    client_id: config.OIDC_CLIENT_ID,
    scopes: ["openid", "profile"],
  }));

  app.post("/auth/token", limit, async (req) => {
    const b = tokenBody.parse(req.body);
    let id;
    try {
      id = await oidc.exchange({ code: b.code, verifier: b.code_verifier, redirectUri: b.redirect_uri });
    } catch (e) {
      req.log.warn({ err: (e as Error).message }, "oidc exchange failed");
      throw new ApiError(401, "invalid_grant");
    }
    const { userId, deviceId, refresh } = await loginUser(db, id, b.device);
    return response(userId, deviceId, refresh);
  });

  // Browser login: authorization code + PKCE done by the server, result handed over in cookies.
  app.get("/auth/web/login", limit, async (req, reply) => {
    const ret = safeReturn(z.object({ return: z.string().max(200).optional() }).parse(req.query).return);
    const state = randomBytes(16).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const payload = Buffer.from(JSON.stringify({ state, verifier, ret })).toString("base64url");
    const url = await oidc.authUrl({ redirectUri: callbackUrl, state, challenge }).catch((e) => {
      req.log.warn({ err: (e as Error).message }, "identity provider unreachable");
      throw new ApiError(502, "idp_unavailable");
    });
    // Lax: the IdP redirects back with a cross-site navigation, Strict would drop the cookie
    reply.header("set-cookie", cookie(LOGIN_COOKIE, `${payload}.${sign(payload)}`, { maxAge: 600, path: "/api/v1/auth/web", sameSite: "Lax", secure }));
    return reply.redirect(url);
  });

  app.get("/auth/web/callback", limit, async (req, reply) => {
    const q = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(200) }).parse(req.query);
    const [payload, mac] = (parseCookies(req.headers.cookie)[LOGIN_COOKIE] ?? "").split(".");
    if (!payload || !mac || !sameString(sign(payload), mac)) throw new ApiError(401, "invalid_login");
    const { state, verifier, ret } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!sameString(state, q.state)) throw new ApiError(401, "invalid_login");
    let id;
    try {
      id = await oidc.exchange({ code: q.code, verifier, redirectUri: callbackUrl });
    } catch (e) {
      req.log.warn({ err: (e as Error).message }, "oidc exchange failed");
      throw new ApiError(401, "invalid_grant");
    }
    const { userId, deviceId, refresh } = await loginUser(db, id, { name: "Web browser", platform: "web", app_version: "web" });
    reply.header("set-cookie", [...session(ACCESS_TTL_S, access(userId, deviceId), refresh), clearLogin]);
    return reply.redirect(safeReturn(ret));
  });

  app.post("/auth/refresh", limit, async (req, reply) => {
    const bodyToken = (req.body as { refresh_token?: unknown } | undefined)?.refresh_token;
    const viaCookie = bodyToken === undefined;
    let raw: string | undefined;
    if (viaCookie) {
      if (req.headers["x-remio-csrf"] !== "1") throw new ApiError(403, "csrf");
      raw = parseCookies(req.headers.cookie)[RT_COOKIE];
    } else raw = refreshBody.parse(req.body).refresh_token;

    try {
      const p = raw ? parseRefresh(raw) : null;
      if (!p) throw new ApiError(401, "invalid_grant");
      const fresh = newRefresh(p.deviceId);
      // compare-and-swap rotation: only the holder of the current token wins
      const [row] = await db
        .update(devices)
        .set({ refreshTokenHash: fresh.hash })
        .where(and(eq(devices.id, p.deviceId), eq(devices.refreshTokenHash, p.hash), isNull(devices.revokedAt)))
        .returning({ userId: devices.userId });
      const [u] = row ? await db.select({ status: users.status }).from(users).where(eq(users.id, row.userId)) : [];
      if (!row || u?.status !== "active") {
        // stale or replayed token: assume theft, revoke the device (client must log in again)
        await db.update(devices)
          .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
          .where(and(eq(devices.id, p.deviceId), isNull(devices.revokedAt)));
        throw new ApiError(401, "invalid_grant");
      }
      if (!viaCookie) return response(row.userId, p.deviceId, fresh.token);
      reply.header("set-cookie", session(ACCESS_TTL_S, access(row.userId, p.deviceId), fresh.token));
      return { expires_in: ACCESS_TTL_S, device_id: p.deviceId };
    } catch (e) {
      if (!(viaCookie && e instanceof ApiError)) throw e;
      // dead cookie session: clear it so the browser stops sending it
      return reply.code(e.status).header("set-cookie", session(0, "", "")).send({ code: e.code, message: e.message });
    }
  });

  app.post("/auth/logout", { preHandler: o.authenticate }, async (req, reply) => {
    await db.update(devices)
      .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
      .where(eq(devices.id, req.auth.deviceId));
    o.notifier.closeDevice(req.auth.deviceId);
    return reply.code(204).header("set-cookie", session(0, "", "")).send();
  });
}
