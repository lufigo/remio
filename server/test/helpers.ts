import pg from "pg";
import { buildApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import type { Oidc } from "../src/lib/oidc.js";
import { randomUUID } from "node:crypto";

export const url = process.env.TEST_DATABASE_URL;
const config: any = {
  OIDC_ISSUER: "https://id.example", OIDC_CLIENT_ID: "remio", TOKEN_SIGNING_KEY: "k".repeat(32),
  TRUST_PROXY: false, AUTH_RATE_LIMIT_MAX: 100000, SYNC_RATE_LIMIT_MAX: 100000,
};
// fake IdP: the code is the subject
const oidc: Oidc = { exchange: async ({ code }) => ({ sub: code, name: code }) };

export async function setup() {
  const pool = new pg.Pool({ connectionString: url });
  await runMigrations(pool);
  const app = await buildApp({ pool, config, oidc, quiet: true });
  const call = async (method: any, path: string, body?: object, token?: string) => {
    const r = await app.inject({ method, url: `/api/v1${path}`, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() };
  };
  const login = async (sub: string) =>
    (await call("POST", "/auth/token", {
      code: sub, code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb",
      device: { name: "Test", platform: "ios", app_version: "1.0" },
    })).body as { access_token: string; device_id: string };
  const reset = () => pool.query("truncate users, devices, lists, sync_state cascade");
  const close = async () => { await app.close(); await pool.end(); };
  return { pool, call, login, reset, close };
}

export type Session = { access_token: string; device_id: string };
export const uid = () => randomUUID();
export const f = (v: unknown, hlc: string) => ({ v, hlc });
