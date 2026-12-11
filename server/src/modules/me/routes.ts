import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { authTokens, devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { checkPassword, hashPassword, PASSWORD_MAX } from "../../lib/password.js";
import { newPassword } from "../auth/routes.js";
import { clearAll } from "../auth/throttle.js";

const prefsPatch = z
  .object({
    all_day_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    notify_assigned: z.boolean(),
    locale: z.enum(["cs", "en"]),
  })
  .partial()
  .strict();
// display_name sits next to the prefs in the same PATCH
const mePatch = prefsPatch.extend({ display_name: z.string().trim().min(1).max(100) }).partial().strict();
const passwordBody = z.object({ current_password: z.string().max(PASSWORD_MAX).optional(), new_password: newPassword });
const defaults = { all_day_time: "09:00", notify_assigned: true, locale: "cs" };
const pushBody = z.object({ provider: z.enum(["apns", "fcm"]), token: z.string().min(1).max(4096) }).refine(
  (b) => (b.provider === "apns" ? /^[0-9a-fA-F]{32,200}$/.test(b.token) : /^[\w:.-]{20,4096}$/.test(b.token)),
  "invalid token format",
);
const deviceParams = z.object({ deviceId: z.string().uuid() });

export function meRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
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

  // Changing the password signs out every other device: a thief who knew the old one loses access (D-075).
  // An OIDC user without a password may set a first one, which adds email and password sign-in.
  app.post("/me/password", { ...pre, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = passwordBody.parse(req.body);
    const [u] = await db.select().from(users).where(eq(users.id, req.auth.userId));
    if (u!.passwordHash ? !(await checkPassword(u!.passwordHash, b.current_password ?? "")) : !u!.email) {
      throw new ApiError(u!.passwordHash ? 403 : 409, u!.passwordHash ? "wrong_password" : "no_email");
    }
    const hash = await hashPassword(b.new_password);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: hash }).where(eq(users.id, u!.id));
      await clearAll(tx, u!.id);
      // a reset link issued before the change must not undo it
      await tx.update(authTokens).set({ usedAt: new Date() })
        .where(and(eq(authTokens.userId, u!.id), eq(authTokens.kind, "reset"), isNull(authTokens.usedAt)));
    });
    const others = await db.update(devices)
      .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
      .where(and(eq(devices.userId, u!.id), ne(devices.id, req.auth.deviceId), isNull(devices.revokedAt)))
      .returning({ id: devices.id });
    for (const d of others) o.notifier.closeDevice(d.id);
    return reply.code(204).send();
  });

  app.get("/me/devices", pre, async (req) => {
    const rows = await db.select().from(devices)
      .where(and(eq(devices.userId, req.auth.userId), isNull(devices.revokedAt)));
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
    o.notifier.closeDevice(rows[0]!.id);
    return reply.code(204).send();
  });

  app.put("/me/devices/:deviceId/push-token", pre, async (req, reply) => {
    const b = pushBody.parse(req.body);
    const rows = await db.update(devices)
      .set({ pushProvider: b.provider, pushToken: b.token })
      .where(own(req)).returning({ id: devices.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    return reply.code(204).send();
  });
}
