import { and, eq } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import type { Db } from "../db/index.js";
import { devices, users } from "../db/schema.js";
import { ApiError } from "../lib/errors.js";
import { verifyAccess } from "../lib/tokens.js";

export type AuthInfo = { userId: string; deviceId: string; role: "admin" | "user"; exp: number };
declare module "fastify" {
  interface FastifyRequest { auth: AuthInfo }
}

/** preHandler: valid signature AND device not revoked AND user active, so logout and block act immediately. */
export const authenticate = (db: Db, key: string) => async (req: FastifyRequest) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
  const claims = m && verifyAccess(key, m[1]!);
  if (!claims) throw new ApiError(401, "unauthorized");
  const [row] = await db
    .select({ role: users.role, status: users.status, revokedAt: devices.revokedAt })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .where(and(eq(devices.id, claims.deviceId), eq(users.id, claims.userId)));
  if (!row || row.revokedAt || row.status !== "active") throw new ApiError(401, "unauthorized");
  req.auth = { userId: claims.userId, deviceId: claims.deviceId, role: row.role, exp: claims.exp };
};
