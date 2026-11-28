import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";

const prefsPatch = z
  .object({
    all_day_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    notify_assigned: z.boolean(),
    locale: z.enum(["cs", "en"]),
  })
  .partial()
  .strict();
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
    return { id: u!.id, display_name: u!.displayName, role: u!.role, device_id: deviceId, prefs: { ...defaults, ...(u!.prefs as object) } };
  };

  app.get("/me", pre, (req) => me(req.auth.userId, req.auth.deviceId));

  app.patch("/me", pre, async (req) => {
    const patch = prefsPatch.parse(req.body);
    await db.update(users)
      .set({ prefs: sql`${users.prefs} || ${JSON.stringify(patch)}::jsonb` })
      .where(eq(users.id, req.auth.userId));
    return me(req.auth.userId, req.auth.deviceId);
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
