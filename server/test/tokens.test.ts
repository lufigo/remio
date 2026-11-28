import { describe, expect, it } from "vitest";
import { ACCESS_TTL_S, newRefresh, parseRefresh, signAccess, verifyAccess } from "../src/lib/tokens.js";

const key = "k".repeat(32);
const u = "0b7f0000-0000-4000-8000-000000000001";
const d = "0b7f0000-0000-4000-8000-000000000002";

describe("access token", () => {
  it("round-trips", () => {
    expect(verifyAccess(key, signAccess(key, u, d, 0), 1)).toEqual({ userId: u, deviceId: d, exp: ACCESS_TTL_S });
  });
  it("rejects expiry, wrong key, tampering and garbage", () => {
    const t = signAccess(key, u, d, 0);
    expect(verifyAccess(key, t, ACCESS_TTL_S * 1000 + 1)).toBeNull();
    expect(verifyAccess("x".repeat(32), t, 1)).toBeNull();
    const [h, , s] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "other", did: d, exp: 9999999999 })).toString("base64url");
    expect(verifyAccess(key, `${h}.${forged}.${s}`, 1)).toBeNull();
    expect(verifyAccess(key, "a.b", 1)).toBeNull();
    expect(verifyAccess(key, `${h}.${forged}.`, 1)).toBeNull();
  });
});

describe("refresh token", () => {
  it("parses its own tokens and rejects malformed ones", () => {
    const r = newRefresh(d);
    expect(parseRefresh(r.token)).toEqual({ deviceId: d, hash: r.hash });
    expect(parseRefresh("nope")).toBeNull();
    expect(parseRefresh(`${d}.a.b`)).toBeNull();
  });
});
