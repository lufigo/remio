import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { davProfileLinks, devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Mailer } from "../../lib/mail.js";
import { OIDC_SCOPES, normalizeEmail, type Oidc, type OidcIdentity } from "../../lib/oidc.js";
import { PASSWORD_MAX, PASSWORD_MIN, checkPassword, hashPassword } from "../../lib/password.js";
import type { Notifier } from "../sync/notifier.js";
import { AT_COOKIE, LOGIN_COOKIE, RT_COOKIE, cookie, parseCookies } from "../../lib/cookies.js";
import { ACCESS_TTL_S, newRefresh, parseRefresh, signAccess } from "../../lib/tokens.js";
import { consumeLink, createLink, linkMail, linkUrl, peekLink } from "./links.js";
import { authSettings, userCount } from "./settings.js";
import { clearAddress, clearAll, isLocked, recordFailure } from "./throttle.js";

export const platform = z.enum(["ios", "android", "macos", "windows", "web"]);
const device = z.object({ name: z.string().min(1).max(100), platform, app_version: z.string().min(1).max(50) });
const tokenBody = z.object({
  code: z.string().min(1).max(2048),
  code_verifier: z.string().min(43).max(128),
  redirect_uri: z.string().url().max(2048),
  device,
});
const refreshBody = z.object({ refresh_token: z.string().min(1).max(512) });
const email = z.string().max(254).transform((v, ctx) => normalizeEmail(v) ?? (ctx.addIssue({ code: "custom", message: "invalid email" }), z.NEVER));
export const newPassword = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);
const displayName = z.string().trim().min(1).max(100);
const linkToken = z.string().min(20).max(100);
// device present: a native client gets tokens in the body; absent: the web gets cookies (SERVER.md)
const loginBody = z.object({ email: z.string().max(254), password: z.string().min(1).max(PASSWORD_MAX), device: device.optional() });
const registerBody = z.object({ name: displayName, email, password: newPassword, device: device.optional() });
const acceptBody = z.object({ token: linkToken, name: displayName, password: newPassword, device: device.optional() });

type DeviceInfo = z.infer<typeof device>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const WEB_DEVICE: DeviceInfo = { name: "Web browser", platform: "web", app_version: "web" };

async function addDevice(tx: Tx, userId: string, d: DeviceInfo, signIn: "oidc" | "password" | "link") {
  const deviceId = randomUUID();
  const refresh = newRefresh(deviceId);
  await tx.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
  await tx.insert(devices).values({
    id: deviceId, userId, name: d.name, platform: d.platform, appVersion: d.app_version, refreshTokenHash: refresh.hash, signIn, signedInAt: new Date(),
  });
  return { userId, deviceId, refresh: refresh.token };
}

// serialize account creation, so exactly one first user becomes admin and two sign-ups cannot share an email
const lockUsers = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(1)`);
const emailTaken = async (tx: Tx, e: string, except?: string) =>
  (await tx.select({ id: users.id }).from(users).where(except ? and(eq(users.email, e), ne(users.id, except)) : eq(users.email, e))).length > 0;

/**
 * OIDC sign-in: finds the user by issuer and subject or creates one (the first becomes admin, D-017). A new
 * OIDC identity never takes over a local account with the same email: `409 email_taken` (D-075).
 */
async function loginOidc(db: Db, id: OidcIdentity, d: DeviceInfo) {
  return db.transaction(async (tx) => {
    await lockUsers(tx);
    let [user] = await tx.select().from(users).where(and(eq(users.oidcIssuer, id.issuer), eq(users.oidcSub, id.sub)));
    if (!user) {
      if (id.email && (await emailTaken(tx, id.email))) throw new ApiError(409, "email_taken");
      const n = await userCount(tx);
      [user] = await tx.insert(users).values({
        id: randomUUID(), oidcIssuer: id.issuer, oidcSub: id.sub, email: id.email,
        emailVerifiedAt: id.email ? new Date() : null, displayName: id.name, role: n === 0 ? "admin" : "user",
      }).returning();
    }
    if (user!.status !== "active") throw new ApiError(403, "blocked");
    // the address follows the provider, unless another account already uses the new one
    const mail = id.email && id.email !== user!.email && !(await emailTaken(tx, id.email, user!.id)) ? { email: id.email, emailVerifiedAt: new Date() } : {};
    await tx.update(users).set({ displayName: id.name, ...mail }).where(eq(users.id, user!.id));
    return addDevice(tx, user!.id, d, "oidc");
  });
}

const sameString = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
// only same-origin relative paths, never `//host` or `/\host`
const safeReturn = (r?: string) => (r && /^\/(?![/\\])[\w\-./?=&%#]*$/.test(r) ? r : "/");

export function authRoutes(app: FastifyInstance, o: { db: Db; config: Config; oidc: Oidc | null; mailer: Mailer; notifier: Notifier; authenticate: any }) {
  const { db, config, oidc, mailer } = o;
  const limit = { config: { rateLimit: { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: "1 minute" } } };
  const secure = new URL(config.PUBLIC_URL).protocol === "https:";
  const callbackUrl = `${config.PUBLIC_URL.replace(/\/$/, "")}/api/v1/auth/web/callback`;
  const sign = (v: string) => createHmac("sha256", config.TOKEN_SIGNING_KEY).update(`login:${v}`).digest("base64url");
  const access = (userId: string, deviceId: string) => signAccess(config.TOKEN_SIGNING_KEY, userId, deviceId);
  const settings = () => authSettings(db, { oidc: !!oidc, mail: mailer.enabled });
  const response = (userId: string, deviceId: string, refresh: string) => ({
    access_token: access(userId, deviceId),
    refresh_token: refresh,
    expires_in: ACCESS_TTL_S,
    device_id: deviceId,
  });
  // Web sessions: tokens live only in HttpOnly cookies, never in JS (SERVER.md).
  const session = (maxAge: number, at: string, rt: string) => [
    cookie(AT_COOKIE, at, { maxAge, path: "/api", sameSite: "Strict", secure }),
    cookie(RT_COOKIE, rt, { maxAge: maxAge && 60 * 86400, path: "/api/v1/auth", sameSite: "Strict", secure }),
  ];
  const clearLogin = cookie(LOGIN_COOKIE, "", { maxAge: 0, path: "/api/v1/auth/web", sameSite: "Lax", secure });
  // the web variant of a JSON sign-in sets cookies, so it needs the same CSRF header as other cookie requests
  const webOnly = (req: FastifyRequest) => { if (req.headers["x-remio-csrf"] !== "1") throw new ApiError(403, "csrf"); };
  const signedIn = (reply: FastifyReply, s: { userId: string; deviceId: string; refresh: string }, native: boolean) => {
    if (native) return response(s.userId, s.deviceId, s.refresh);
    reply.header("set-cookie", session(ACCESS_TTL_S, access(s.userId, s.deviceId), s.refresh));
    return { expires_in: ACCESS_TTL_S, device_id: s.deviceId };
  };
  const requireLocal = async () => {
    const s = await settings();
    if (!s.local) throw new ApiError(403, "local_disabled");
    return s;
  };
  const sendLink = (req: FastifyRequest, to: string, kind: "invite" | "reset" | "verify", token: string, inviter?: string) => {
    const m = linkMail(config, kind, linkUrl(config, kind, token), { inviter });
    // not awaited: the reply must not take longer when an account exists (no enumeration by timing)
    return mailer.send(to, m.subject, m.text).then(() => true, (e) => { req.log.warn({ err: (e as Error).message, kind }, "mail not sent"); return false; });
  };

  app.get("/auth/config", async () => {
    const s = await settings();
    const first = (await userCount(db)) === 0;
    return {
      oidc: oidc ? { name: oidc.name, issuer: oidc.issuer, client_id: oidc.clientId, scopes: OIDC_SCOPES } : null,
      local: s.local,
      // until the first account exists sign-up stays open, and that account becomes the admin (D-075)
      registration: s.local && (s.registration || first),
      mail: mailer.enabled,
      setup: first, // no account yet: the web offers to create the admin
      // clients up to Android 0.1.x read these
      ...(oidc ? { issuer: oidc.issuer, client_id: oidc.clientId, scopes: OIDC_SCOPES } : {}),
    };
  });

  const needOidc = () => { if (!oidc) throw new ApiError(404, "oidc_disabled"); return oidc; };
  const exchange = async (req: FastifyRequest, a: { code: string; verifier: string; redirectUri: string }) => {
    try {
      return await needOidc().exchange(a);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      req.log.warn({ err: (e as Error).message }, "oidc exchange failed");
      throw new ApiError(401, "invalid_grant");
    }
  };

  app.post("/auth/token", limit, async (req) => {
    const b = tokenBody.parse(req.body);
    const id = await exchange(req, { code: b.code, verifier: b.code_verifier, redirectUri: b.redirect_uri });
    const { userId, deviceId, refresh } = await loginOidc(db, id, b.device);
    return response(userId, deviceId, refresh);
  });

  // Browser login: authorization code + PKCE done by the server, result handed over in cookies.
  app.get("/auth/web/login", limit, async (req, reply) => {
    const idp = needOidc();
    const ret = safeReturn(z.object({ return: z.string().max(200).optional() }).parse(req.query).return);
    const state = randomBytes(16).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const payload = Buffer.from(JSON.stringify({ state, verifier, ret })).toString("base64url");
    const url = await idp.authUrl({ redirectUri: callbackUrl, state, challenge }).catch((e) => {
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
    let s;
    try {
      s = await loginOidc(db, await exchange(req, { code: q.code, verifier, redirectUri: callbackUrl }), WEB_DEVICE);
    } catch (e) {
      // a browser landed here from the IdP: show the reason on the sign-in page instead of a JSON error
      if (e instanceof ApiError && ["email_taken", "blocked"].includes(e.code)) {
        return reply.header("set-cookie", clearLogin).redirect(`/#/login?error=${e.code}`);
      }
      throw e;
    }
    reply.header("set-cookie", [...session(ACCESS_TTL_S, access(s.userId, s.deviceId), s.refresh), clearLogin]);
    return reply.redirect(safeReturn(ret));
  });

  // Local accounts (D-075). A wrong password and an unknown email give the same answer in the same time.
  app.post("/auth/login", limit, async (req, reply) => {
    const b = loginBody.parse(req.body);
    if (!b.device) webOnly(req);
    const s = await requireLocal();
    const e = normalizeEmail(b.email);
    const [user] = e ? await db.select().from(users).where(eq(users.email, e)) : [];
    const ok = await checkPassword(user?.passwordHash, b.password);
    const locked = !!user && (await isLocked(db, user.id, req.ip, user.lockedUntil));
    if (!user || !ok || locked) {
      if (user && !ok && !locked) {
        const l = await recordFailure(db, user.id, req.ip);
        if (l.pair || l.account) req.log.warn({ user: user.id, scope: l.account ? "account" : "address" }, "sign-in locked after failed passwords");
      }
      throw new ApiError(401, "invalid_credentials");
    }
    // the password was right: from here on the answers may be specific
    if (user.status !== "active") throw new ApiError(403, "blocked");
    if (s.verifyEmail && !user.emailVerifiedAt) throw new ApiError(403, "email_unverified");
    const sess = await db.transaction(async (tx) => {
      await clearAddress(tx, user.id, req.ip);
      return addDevice(tx, user.id, b.device ?? WEB_DEVICE, "password");
    });
    return signedIn(reply, sess, !!b.device);
  });

  app.post("/auth/register", limit, async (req, reply) => {
    const b = registerBody.parse(req.body);
    if (!b.device) webOnly(req);
    const s = await requireLocal();
    const hash = await hashPassword(b.password);
    const r = await db.transaction(async (tx) => {
      await lockUsers(tx);
      const n = await userCount(tx);
      if (!s.registration && n > 0) throw new ApiError(403, "registration_closed");
      if (await emailTaken(tx, b.email)) throw new ApiError(409, "email_taken");
      const verify = s.verifyEmail && n > 0; // the first user (admin) has no one to wait for
      const [u] = await tx.insert(users).values({
        id: randomUUID(), email: b.email, passwordHash: hash, displayName: b.name,
        emailVerifiedAt: verify ? null : new Date(), role: n === 0 ? "admin" : "user",
      }).returning({ id: users.id });
      if (verify) return { verify: await createLink(tx, { kind: "verify", userId: u!.id }) };
      return { session: await addDevice(tx, u!.id, b.device ?? WEB_DEVICE, "password") };
    });
    req.log.info({ user: r.session?.userId }, "account registered");
    if (r.verify) {
      void sendLink(req, b.email, "verify", r.verify.token);
      return reply.code(202).send({ status: "verify_email" });
    }
    return signedIn(reply, r.session!, !!b.device);
  });

  app.post("/auth/invite/check", limit, async (req) => {
    const { token } = z.object({ token: linkToken }).parse(req.body);
    const row = await peekLink(db, "invite", token);
    return { email: row.email, name: row.name, expires_at: row.expiresAt };
  });

  app.post("/auth/invite/accept", limit, async (req, reply) => {
    const b = acceptBody.parse(req.body);
    if (!b.device) webOnly(req);
    await requireLocal();
    const hash = await hashPassword(b.password);
    const sess = await db.transaction(async (tx) => {
      await lockUsers(tx);
      const inv = await consumeLink(tx, "invite", b.token);
      if (await emailTaken(tx, inv.email!)) throw new ApiError(409, "email_taken");
      // the link came to that address, which verifies it
      const [u] = await tx.insert(users).values({
        id: randomUUID(), email: inv.email!, passwordHash: hash, displayName: b.name, emailVerifiedAt: new Date(),
      }).returning({ id: users.id });
      return addDevice(tx, u!.id, b.device ?? WEB_DEVICE, "link");
    });
    req.log.info({ user: sess.userId }, "invitation accepted");
    return signedIn(reply, sess, !!b.device);
  });

  // always 202: whether the address has an account stays unknown to the caller
  app.post("/auth/password/forgot", limit, async (req, reply) => {
    const { email: e } = z.object({ email }).parse(req.body);
    const s = await settings();
    if (s.local && mailer.enabled) {
      const [u] = await db.select().from(users).where(eq(users.email, e));
      if (u?.passwordHash && u.status === "active") void createLink(db, { kind: "reset", userId: u.id }).then((l) => sendLink(req, e, "reset", l.token))
        .catch((x) => req.log.error({ err: (x as Error).message }, "reset link not created"));
    }
    return reply.code(202).send({ mail: mailer.enabled });
  });

  app.post("/auth/password/reset", limit, async (req, reply) => {
    const b = z.object({ token: linkToken, password: newPassword }).parse(req.body);
    await requireLocal();
    const hash = await hashPassword(b.password);
    const userId = await db.transaction(async (tx) => {
      const link = await consumeLink(tx, "reset", b.token);
      // a link sent by email proves the address; one an admin handed over does not
      await tx.update(users).set({
        passwordHash: hash,
        ...(link.createdBy ? {} : { emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` }),
      }).where(eq(users.id, link.userId!));
      await clearAll(tx, link.userId!);
      // whoever knew the old password is signed out everywhere
      await tx.update(devices).set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
        .where(and(eq(devices.userId, link.userId!), isNull(devices.revokedAt)));
      await tx.delete(davProfileLinks).where(eq(davProfileLinks.userId, link.userId!));
      return link.userId!;
    });
    const devs = await db.select({ id: devices.id }).from(devices).where(eq(devices.userId, userId));
    for (const d of devs) o.notifier.closeDevice(d.id);
    req.log.info({ user: userId }, "password reset");
    return reply.code(204).send();
  });

  app.post("/auth/verify", limit, async (req, reply) => {
    const { token } = z.object({ token: linkToken }).parse(req.body);
    await db.transaction(async (tx) => {
      const link = await consumeLink(tx, "verify", token);
      await tx.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, link.userId!));
    });
    return reply.code(204).send();
  });

  app.post("/auth/verify/resend", limit, async (req, reply) => {
    const { email: e } = z.object({ email }).parse(req.body);
    if (mailer.enabled) {
      const [u] = await db.select().from(users).where(eq(users.email, e));
      if (u && !u.emailVerifiedAt && u.passwordHash) void createLink(db, { kind: "verify", userId: u.id }).then((l) => sendLink(req, e, "verify", l.token))
        .catch((x) => req.log.error({ err: (x as Error).message }, "verify link not created"));
    }
    return reply.code(202).send();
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
        .set({ refreshTokenHash: fresh.hash, prevRefreshTokenHash: p.hash })
        .where(and(eq(devices.id, p.deviceId), eq(devices.refreshTokenHash, p.hash), isNull(devices.revokedAt)))
        .returning({ userId: devices.userId });
      const [u] = row ? await db.select({ status: users.status }).from(users).where(eq(users.id, row.userId)) : [];
      if (!row || u?.status !== "active") {
        // the token rotated away last, presented again: assume theft, revoke the device (client must log in again).
        // An unknown secret changes nothing, or anyone who learns a device id could sign that device out.
        await db.update(devices)
          .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
          .where(and(eq(devices.id, p.deviceId), isNull(devices.revokedAt), row ? undefined : eq(devices.prevRefreshTokenHash, p.hash)));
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
    // an unused link to a calendar profile ends with the sign-out (D-106)
    await db.delete(davProfileLinks).where(eq(davProfileLinks.userId, req.auth.userId));
    o.notifier.closeDevice(req.auth.deviceId);
    return reply.code(204).header("set-cookie", session(0, "", "")).send();
  });
}
