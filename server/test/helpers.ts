import pg from "pg";
import type { DavTransport } from "../src/modules/calendar/caldav/transport.js";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/index.js";
import { runMigrations } from "../src/db/migrate.js";
import { inflateRawSync } from "node:zlib";
import type { Oidc } from "../src/lib/oidc.js";
import type { Mailer } from "../src/lib/mail.js";
import type { Pusher, PushResult } from "../src/lib/push/index.js";
import type { FeedFetcher } from "../src/modules/calendar/fetch.js";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const url = process.env.TEST_DATABASE_URL;
const config: any = {
  OIDC_ISSUER: "https://id.example", OIDC_CLIENT_ID: "remio", TOKEN_SIGNING_KEY: "k".repeat(32),
  WEB_DIR: fileURLToPath(new URL("../../web/public", import.meta.url)), PUBLIC_URL: "http://localhost:3000",
  DATA_DIR: mkdtempSync(path.join(tmpdir(), "remio-test-")), MAX_ATTACHMENT_BYTES: 1000,
  TRUST_PROXY: false, PUSH_MIN_GAP_MS: 0, AUTH_RATE_LIMIT_MAX: 100000, SYNC_RATE_LIMIT_MAX: 100000, EXPORT_RATE_LIMIT_MAX: 100000, SUBSCRIBE_RATE_LIMIT_MAX: 100000, BOOKING_RATE_LIMIT_MAX: 100000,
};
// fake IdP: the code is the subject, "<sub>:<email>" also sets a verified email
export const oidc: Oidc = {
  name: "TestID", issuer: "https://id.example", clientId: "remio",
  exchange: async ({ code }) => {
    if (code === "bad") throw new Error("invalid");
    const [sub, email] = code.split(":") as [string, string | undefined];
    return { issuer: "https://id.example", sub, name: sub, email: email ?? null };
  },
  authUrl: async ({ state, challenge, redirectUri }) =>
    `https://idp.example/authorize?state=${state}&code_challenge=${challenge}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  ping: async () => true,
};

export function fakePusher() {
  const calls: { provider: string; token: string; kind: any }[] = [];
  const results = new Map<string, PushResult>();
  const p: Pusher & { calls: typeof calls; results: typeof results } = {
    calls, results, status: { apns: "ok", fcm: "ok", relay: "off" },
    async send(provider, token, kind) { calls.push({ provider, token, kind }); return results.get(token) ?? "ok"; },
    async check() {},
  };
  return p;
}

export async function waitFor(fn: () => boolean | Promise<boolean>, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error("waitFor timed out");
}

export async function setup(opts: { pusher?: Pusher; config?: object; mailer?: Mailer; oidc?: Oidc | null; feedFetcher?: FeedFetcher; davTransport?: DavTransport } = {}) {
  const pool = new pg.Pool({ connectionString: url });
  await runMigrations(pool);
  const app = await buildApp({
    pool, config: { ...config, ...opts.config }, oidc: opts.oidc === undefined ? oidc : opts.oidc, mailer: opts.mailer, pusher: opts.pusher, quiet: true,
    feedFetcher: opts.feedFetcher, davTransport: opts.davTransport,
  });
  const call = async (method: any, path: string, body?: object, token?: string) => {
    const r = await app.inject({ method, url: `/api/v1${path}`, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.body ? r.json() : null };
  };
  const raw = (method: any, path: string, token: string, payload?: Buffer) =>
    app.inject({ method, url: `/api/v1${path}`, payload, headers: { authorization: `Bearer ${token}`, ...(payload ? { "content-type": "application/octet-stream" } : {}) } });
  const login = async (sub: string) =>
    (await call("POST", "/auth/token", {
      code: sub, code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb",
      device: { name: "Test", platform: "ios", app_version: "1.0" },
    })).body as { access_token: string; device_id: string };
  // A note socket closed by the previous test may still be storing its document; Postgres then aborts one side as a deadlock.
  const reset = async () => {
    for (let attempt = 1; ; attempt++) {
      try { await pool.query("truncate users, devices, lists, sync_state cascade"); return; }
      catch (e) { if ((e as { code?: string }).code !== "40P01" || attempt === 3) throw e; }
    }
  };
  const listen = async () => { await app.listen({ port: 0, host: "127.0.0.1" }); return `http://127.0.0.1:${(app.server.address() as any).port}/api/v1`; };
  const close = async () => { await app.close(); await pool.end(); };
  return { app, pool, db: createDb(pool), dataDir: (config as any).DATA_DIR as string, call, raw, listen, login, reset, close };
}

export type Session = { access_token: string; device_id: string };
export const uid = () => randomUUID();
export const f = (v: unknown, hlc: string) => ({ v, hlc });

/** Minimal ZIP reader for tests: central directory, stored or deflated entries. */
export function readZip(buf: Buffer): Record<string, Buffer> {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip");
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out: Record<string, Buffer> = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad central directory");
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out[name] = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
