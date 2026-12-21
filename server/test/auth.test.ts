import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { oidc } from "./helpers.js";

// Needs a real Postgres: set TEST_DATABASE_URL (see AGENTS.md); skipped otherwise.
const url = process.env.TEST_DATABASE_URL;
const config: any = {
  OIDC_ISSUER: "https://id.example", OIDC_CLIENT_ID: "remio", TOKEN_SIGNING_KEY: "k".repeat(32),
  DATA_DIR: "/tmp", MAX_ATTACHMENT_BYTES: 1000, PUBLIC_URL: "http://localhost:3000", WEB_DIR: "/nonexistent", TRUST_PROXY: false, AUTH_RATE_LIMIT_MAX: 1000,
};
const device = { name: "Test", platform: "ios", app_version: "1.0" };

describe.skipIf(!url)("auth and me", () => {
  const pool = new pg.Pool({ connectionString: url });
  let app: Awaited<ReturnType<typeof buildApp>>;
  beforeAll(async () => {
    await runMigrations(pool);
    app = await buildApp({ pool, config, oidc, quiet: true });
  });
  beforeEach(() => pool.query("truncate users, devices cascade"));
  afterAll(async () => { await app.close(); await pool.end(); });

  const call = (method: any, path: string, body?: object, token?: string) =>
    app.inject({ method, url: `/api/v1${path}`, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const login = async (code: string) =>
    (await call("POST", "/auth/token", { code, code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb", device })).json();

  it("first user is admin, later ones are not", async () => {
    const a = await login("alice");
    const b = await login("bob");
    const me = (await call("GET", "/me", undefined, a.access_token)).json();
    expect(me.role).toBe("admin");
    expect(me.device_id).toBe(a.device_id);
    expect((await call("GET", "/me", undefined, b.access_token)).json().role).toBe("user");
  });

  it("rejects failed OIDC exchange, bad body and missing/forged bearer", async () => {
    expect((await call("POST", "/auth/token", { code: "bad", code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb", device })).statusCode).toBe(401);
    expect((await call("POST", "/auth/token", { code: "x" })).statusCode).toBe(400);
    expect((await call("GET", "/me")).statusCode).toBe(401);
    expect((await call("GET", "/me", undefined, "a.b.c")).statusCode).toBe(401);
  });

  it("rotates refresh tokens and revokes the device on replay", async () => {
    const t = await login("alice");
    const r1 = await call("POST", "/auth/refresh", { refresh_token: t.refresh_token });
    expect(r1.statusCode).toBe(200);
    const t2 = r1.json();
    expect(t2.refresh_token).not.toBe(t.refresh_token);
    expect((await call("GET", "/me", undefined, t2.access_token)).statusCode).toBe(200);
    // replay of the old token: rejected, and everything on that device dies
    expect((await call("POST", "/auth/refresh", { refresh_token: t.refresh_token })).statusCode).toBe(401);
    expect((await call("POST", "/auth/refresh", { refresh_token: t2.refresh_token })).statusCode).toBe(401);
    expect((await call("GET", "/me", undefined, t2.access_token)).statusCode).toBe(401);
  });

  it("a made-up refresh token for a known device id signs nobody out", async () => {
    const t = await login("alice");
    const deviceId = t.refresh_token.split(".")[0];
    expect((await call("POST", "/auth/refresh", { refresh_token: `${deviceId}.garbage` })).statusCode).toBe(401);
    expect((await call("GET", "/me", undefined, t.access_token)).statusCode).toBe(200);
    expect((await call("POST", "/auth/refresh", { refresh_token: t.refresh_token })).statusCode).toBe(200);
  });

  it("logout revokes immediately", async () => {
    const t = await login("alice");
    expect((await call("POST", "/auth/logout", undefined, t.access_token)).statusCode).toBe(204);
    expect((await call("GET", "/me", undefined, t.access_token)).statusCode).toBe(401);
    expect((await call("POST", "/auth/refresh", { refresh_token: t.refresh_token })).statusCode).toBe(401);
  });

  it("blocked user cannot log in, use tokens or refresh", async () => {
    const t = await login("alice");
    await pool.query("update users set status='blocked'");
    expect((await call("GET", "/me", undefined, t.access_token)).statusCode).toBe(401);
    expect((await call("POST", "/auth/refresh", { refresh_token: t.refresh_token })).statusCode).toBe(401);
    expect((await call("POST", "/auth/token", { code: "alice", code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb", device })).statusCode).toBe(403);
  });

  it("prefs merge and validate", async () => {
    const t = await login("alice");
    const r = await call("PATCH", "/me", { all_day_time: "07:30" }, t.access_token);
    expect(r.json().prefs).toEqual({ all_day_time: "07:30", notify_assigned: true, locale: "cs", calendar_view: "week", default_calendar_id: null });
    const cal = await call("PATCH", "/me", { calendar_view: "month", default_calendar_id: "0190a0a0-0000-7000-8000-000000000001" }, t.access_token);
    expect(cal.json().prefs).toMatchObject({ calendar_view: "month", default_calendar_id: "0190a0a0-0000-7000-8000-000000000001" });
    expect((await call("PATCH", "/me", { calendar_view: "decade" }, t.access_token)).statusCode).toBe(400);
    expect((await call("PATCH", "/me", { default_calendar_id: "x" }, t.access_token)).statusCode).toBe(400);
    expect((await call("PATCH", "/me", { all_day_time: "25:00" }, t.access_token)).statusCode).toBe(400);
    expect((await call("PATCH", "/me", { role: "admin" }, t.access_token)).statusCode).toBe(400);
  });

  it("devices are private to their owner", async () => {
    const a = await login("alice");
    const b = await login("bob");
    expect((await call("GET", "/me/devices", undefined, a.access_token)).json()).toHaveLength(1);
    const del = await call("DELETE", `/me/devices/${a.device_id}`, undefined, b.access_token);
    expect(del.statusCode).toBe(404);
    const put = await call("PUT", `/me/devices/${a.device_id}/push-token`, { provider: "apns", token: "ab".repeat(32) }, b.access_token);
    expect(put.statusCode).toBe(404);
    expect((await call("PUT", `/me/devices/${a.device_id}/push-token`, { provider: "apns", token: "ab".repeat(32) }, a.access_token)).statusCode).toBe(204);
    expect((await call("DELETE", `/me/devices/${a.device_id}`, undefined, a.access_token)).statusCode).toBe(204);
  });
});
