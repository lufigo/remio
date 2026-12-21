import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { authTokens, davProfileLinks, devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { checkPassword, hashPassword, PASSWORD_MAX } from "../../lib/password.js";
import { newPassword } from "../auth/routes.js";
import { clearAll } from "../auth/throttle.js";
import type { LiveAccess } from "../notes/ws.js";
import { deleteAccount } from "./delete.js";
import { upToken } from "../../lib/push/unifiedpush.js";
import { vapidPublic } from "../../lib/push/vapid-store.js";

const prefsPatch = z
  .object({
    all_day_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    notify_assigned: z.boolean(),
    locale: z.enum(["cs", "en"]),
    calendar_view: z.enum(["day", "week", "month", "year", "agenda"]),
    default_calendar_id: z.string().uuid().nullable(),
  })
  .partial()
  .strict();
// display_name sits next to the prefs in the same PATCH
const mePatch = prefsPatch.extend({ display_name: z.string().trim().min(1).max(100) }).partial().strict();
const passwordBody = z.object({ current_password: z.string().max(PASSWORD_MAX).optional(), new_password: newPassword });
const defaults = { all_day_time: "09:00", notify_assigned: true, locale: "cs", calendar_view: "week", default_calendar_id: null };
const pushBody = z.union([
  z.object({ provider: z.enum(["apns", "fcm"]), token: z.string().min(1).max(4096) }).refine(
    (b) => (b.provider === "apns" ? /^[0-9a-fA-F]{32,200}$/.test(b.token) : /^[\w:.-]{20,4096}$/.test(b.token)),
    "invalid token format",
  ),
  z.object({ provider: z.literal("unifiedpush"), token: upToken }).transform((b) => ({ provider: b.provider, token: JSON.stringify(b.token) })),
]);
const deviceParams = z.object({ deviceId: z.string().uuid() });

/** How long after an OIDC sign-in a first password may be set. */
const FIRST_PASSWORD_WINDOW_MS = 10 * 60_000;

export function meRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any; dataDir: string; live: LiveAccess }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  const own = (req: { auth: { userId: string }; params: unknown }) => {
    const { deviceId } = deviceParams.parse(req.params);
    return and(eq(devices.id, deviceId), eq(devices.userId, req.auth.userId), isNull(devices.revokedAt));
  };
  const me = async (userId: string, deviceId?: string) => {
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    return {
      id: u!.id, display_name: u!.displayName, role: u!.role, device_id: deviceId, prefs: { ...defaults, ...(u!.prefs as object) },
      email: u!.email, has_password: !!u!.passwordHash, oidc: !!u!.oidcSub,
    };
  };

  app.get("/me", pre, (req) => me(req.auth.userId, req.auth.deviceId));

  app.patch("/me", pre, async (req) => {
    const { display_name, ...patch } = mePatch.parse(req.body);
    await db.update(users)
      .set({ prefs: sql`${users.prefs} || ${JSON.stringify(patch)}::jsonb`, ...(display_name ? { displayName: display_name } : {}) })
      .where(eq(users.id, req.auth.userId));
    return me(req.auth.userId, req.auth.deviceId);
  });

  // Deleting the account (D-069), required in the app by the App Store. A password account confirms with its password,
  // so a stolen access token alone cannot do it; an OIDC-only account has nothing to re-enter and confirms in the app.
  app.delete("/me", { ...pre, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = z.object({ password: z.string().max(PASSWORD_MAX).optional() }).strict().parse(req.body ?? {});
    const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, req.auth.userId));
    if (u?.hash && !(await checkPassword(u.hash, b.password ?? ""))) throw new ApiError(403, "wrong_password");
    const r = await deleteAccount(db, req.auth.userId, o.dataDir);
    req.log.info({ user: req.auth.userId }, "account deleted");
    for (const d of r.devices) o.notifier.closeDevice(d);
    if (r.listIds.length || r.calendarIds.length) void o.notifier.afterWrite({ listIds: r.listIds, calendarIds: r.calendarIds, origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
    if (r.noteUsers.length) o.notifier.notesChanged(r.noteUsers);
    o.live.revalidate();
    return reply.code(204).send(); // a web session dies with its revoked device
  });

  // Changing the password signs out every other device: a thief who knew the old one loses access (D-075).
  // An OIDC user without a password may set a first one, which adds email and password sign-in. It is a lasting credential,
  // so the session alone is not enough: this device must have signed in through OIDC a few minutes ago (step-up), or a stolen
  // access token would turn into a password the owner cannot remove.
  app.post("/me/password", { ...pre, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = passwordBody.parse(req.body);
    const [u] = await db.select().from(users).where(eq(users.id, req.auth.userId));
    if (u!.passwordHash) {
      if (!(await checkPassword(u!.passwordHash, b.current_password ?? ""))) throw new ApiError(403, "wrong_password");
    } else {
      if (!u!.email) throw new ApiError(409, "no_email");
      const [d] = await db.select({ how: devices.signIn, at: devices.signedInAt }).from(devices).where(eq(devices.id, req.auth.deviceId));
      if (d?.how !== "oidc" || !d.at || Date.now() - d.at.getTime() > FIRST_PASSWORD_WINDOW_MS) throw new ApiError(403, "reauth_required");
    }
    const hash = await hashPassword(b.new_password);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: hash }).where(eq(users.id, u!.id));
      await clearAll(tx, u!.id);
      // a reset link issued before the change must not undo it
      await tx.update(authTokens).set({ usedAt: new Date() })
        .where(and(eq(authTokens.userId, u!.id), eq(authTokens.kind, "reset"), isNull(authTokens.usedAt)));
      // an unused link to a calendar profile would make a password after the change (D-106)
      await tx.delete(davProfileLinks).where(eq(davProfileLinks.userId, u!.id));
    });
    const others = await db.update(devices)
      .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
      .where(and(eq(devices.userId, u!.id), ne(devices.id, req.auth.deviceId), isNull(devices.revokedAt)))
      .returning({ id: devices.id });
    for (const d of others) o.notifier.closeDevice(d.id);
    return reply.code(204).send();
  });

  app.get("/me/devices", pre, async (req) => {
    // app passwords for calendar apps (D-105) have their own list
    const rows = await db.select().from(devices)
      .where(and(eq(devices.userId, req.auth.userId), isNull(devices.revokedAt), ne(devices.platform, "caldav")));
    return rows.map((d) => ({
      id: d.id, user_id: d.userId, name: d.name, platform: d.platform, app_version: d.appVersion,
      push_provider: d.pushProvider ?? "none", last_sync_at: d.lastSyncAt,
    }));
  });

  app.delete("/me/devices/:deviceId", pre, async (req, reply) => {
    const rows = await db.update(devices)
      .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
      .where(own(req)).returning({ id: devices.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    await db.delete(davProfileLinks).where(eq(davProfileLinks.userId, req.auth.userId)); // D-106
    o.notifier.closeDevice(rows[0]!.id);
    return reply.code(204).send();
  });

  // public half of the VAPID key, for UnifiedPush registration on the device (D-086)
  app.get("/me/push/vapid", pre, async () => ({ public_key: await vapidPublic(db) }));

  app.put("/me/devices/:deviceId/push-token", pre, async (req, reply) => {
    const b = pushBody.parse(req.body);
    const rows = await db.update(devices)
      .set({ pushProvider: b.provider, pushToken: b.token })
      .where(own(req)).returning({ id: devices.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    return reply.code(204).send();
  });
}
