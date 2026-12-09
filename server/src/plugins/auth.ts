import { and, eq } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import type { Db } from "../db/index.js";
import { devices, users } from "../db/schema.js";
import { ApiError } from "../lib/errors.js";
import { AT_COOKIE, parseCookies } from "../lib/cookies.js";
import { verifyAccess } from "../lib/tokens.js";

export type AuthInfo = { userId: string; deviceId: string; role: "admin" | "user"; exp: number };
declare module "fastify" {
  interface FastifyRequest { auth: AuthInfo }
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** preHandler: valid signature AND device not revoked AND user active, so logout and block act immediately. */
export const authenticate = (db: Db, key: string) => async (req: FastifyRequest) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
  let token = m?.[1];
  if (!token) {
    token = parseCookies(req.headers.cookie)[AT_COOKIE];
    // cookie sessions (web): SameSite=Strict plus a custom header that a cross-site form or request cannot send
    if (token && !SAFE.has(req.method) && req.headers["x-remio-csrf"] !== "1") throw new ApiError(403, "csrf");
  }
  const info = token ? await resolveAuth(db, key, token) : null;
  if (!info) throw new ApiError(401, "unauthorized");
  req.auth = info;
};

/** Signature valid AND device not revoked AND user active. Shared with the notes WebSocket. */
export async function resolveAuth(db: Db, key: string, token: string): Promise<AuthInfo | null> {
  const claims = verifyAccess(key, token);
  if (!claims) return null;
  const [row] = await db
    .select({ role: users.role, status: users.status, revokedAt: devices.revokedAt })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .where(and(eq(devices.id, claims.deviceId), eq(users.id, claims.userId)));
  if (!row || row.revokedAt || row.status !== "active") return null;
  return { userId: claims.userId, deviceId: claims.deviceId, role: row.role, exp: claims.exp };
}
