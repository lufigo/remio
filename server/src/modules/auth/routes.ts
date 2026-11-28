import { and, eq, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Oidc } from "../../lib/oidc.js";
import type { Notifier } from "../sync/notifier.js";
import { ACCESS_TTL_S, newRefresh, parseRefresh, signAccess } from "../../lib/tokens.js";

export const platform = z.enum(["ios", "android", "macos", "windows", "web"]);
const tokenBody = z.object({
  code: z.string().min(1).max(2048),
  code_verifier: z.string().min(43).max(128),
  redirect_uri: z.string().url().max(2048),
  device: z.object({ name: z.string().min(1).max(100), platform, app_version: z.string().min(1).max(50) }),
});
const refreshBody = z.object({ refresh_token: z.string().min(1).max(512) });

export function authRoutes(app: FastifyInstance, o: { db: Db; config: Config; oidc: Oidc; notifier: Notifier; authenticate: any }) {
  const { db, config, oidc } = o;
  const limit = { config: { rateLimit: { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: "1 minute" } } };
  const response = (userId: string, deviceId: string, refresh: string) => ({
    access_token: signAccess(config.TOKEN_SIGNING_KEY, userId, deviceId),
    refresh_token: refresh,
    expires_in: ACCESS_TTL_S,
    device_id: deviceId,
    // server_hlc is added with the sync core (stage 3)
  });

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
    const deviceId = randomUUID();
    const refresh = newRefresh(deviceId);
    const userId = await db.transaction(async (tx) => {
      // serialize first-login so exactly one user becomes admin (D-017)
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
        id: deviceId, userId: user!.id, name: b.device.name, platform: b.device.platform,
        appVersion: b.device.app_version, refreshTokenHash: refresh.hash,
      });
      return user!.id;
    });
    return response(userId, deviceId, refresh.token);
  });

  app.post("/auth/refresh", limit, async (req) => {
    const p = parseRefresh(refreshBody.parse(req.body).refresh_token);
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
    return response(row.userId, p.deviceId, fresh.token);
  });

  app.post("/auth/logout", { preHandler: o.authenticate }, async (req, reply) => {
    await db.update(devices)
      .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
      .where(eq(devices.id, req.auth.deviceId));
    o.notifier.closeDevice(req.auth.deviceId);
    return reply.code(204).send();
  });
}
