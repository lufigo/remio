import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Access token: HS256 JWT. The algorithm is fixed here and never read from the token (no alg confusion).
// shortcut: single signing key, no rotation (kid); add when key rotation is decided (SERVER.md open question).
export const ACCESS_TTL_S = 900;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mac = (key: string, data: string) => createHmac("sha256", key).update(data).digest();
const json = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function signAccess(key: string, userId: string, deviceId: string, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const body = `${json({ alg: "HS256", typ: "JWT" })}.${json({ sub: userId, did: deviceId, iat, exp: iat + ACCESS_TTL_S })}`;
  return `${body}.${mac(key, body).toString("base64url")}`;
}

export function verifyAccess(key: string, token: string, now = Date.now()) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  const expected = mac(key, `${h}.${p}`);
  const got = Buffer.from(s, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const c = JSON.parse(Buffer.from(p, "base64url").toString());
    if (typeof c.exp !== "number" || c.exp * 1000 <= now) return null;
    if (typeof c.sub !== "string" || typeof c.did !== "string") return null;
    return { userId: c.sub as string, deviceId: c.did as string, exp: c.exp as number };
  } catch {
    return null;
  }
}

/** Refresh token = `<deviceId>.<secret>`; only the sha256 of the whole string is stored. */
export const hashRefresh = (token: string) => createHash("sha256").update(token).digest("hex");

export function newRefresh(deviceId: string) {
  const token = `${deviceId}.${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashRefresh(token) };
}

export function parseRefresh(token: string) {
  const [deviceId, secret, ...rest] = token.split(".");
  if (!deviceId || !secret || rest.length || !UUID.test(deviceId)) return null;
  return { deviceId, hash: hashRefresh(token) };
}
