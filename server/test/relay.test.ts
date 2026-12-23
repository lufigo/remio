import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { devices, pushDaily, relayDevices } from "../src/db/schema.js";
import { createPusher } from "../src/lib/push/index.js";
import { setup, url } from "./helpers.js";

const RELAY_TOKEN = "rr_" + "a".repeat(43);
const apnsTok = (n: number) => n.toString(16).padStart(64, "0");

/** In-memory relay with the /v1 API of remio-relay. */
function fakeRelay() {
  const devs = new Map<string, { provider: string; token: string; env?: string }>();
  const pushes: { id: string; kind: any }[] = [];
  const st = { results: new Map<string, string>(), limited: false, deviceLimit: Infinity };
  const fetchFn = (async (u: string, init: any) => {
    const p = new URL(u).pathname;
    expect(init.headers.authorization).toBe(`Bearer ${RELAY_TOKEN}`);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const json = (status: number, j?: object) => new Response(j ? JSON.stringify(j) : null, { status });
    if (init.method === "GET" && p === "/v1/instance") return json(200, { plan: "free", paid_until: null, limits: { devices: Math.min(15, st.deviceLimit), pushes_per_day: 1000 }, usage: { devices: devs.size, pushes_today: pushes.length } });
    if (init.method === "POST" && p === "/v1/devices") {
      const same = [...devs].find(([, d]) => d.provider === body.provider && d.token === body.token);
      if (same) return json(200, { id: same[0] });
      if (devs.size >= st.deviceLimit) return json(409, { code: "device_limit" });
      const id = randomUUID();
      devs.set(id, { provider: body.provider, token: body.token, env: body.apns_env });
      return json(201, { id });
    }
    if (init.method === "DELETE" && p.startsWith("/v1/devices/")) { devs.delete(p.split("/").pop()!); return json(204); }
    if (init.method === "POST" && p === "/v1/push") {
      if (st.limited) return json(429, { code: "push_limit" });
      const results: Record<string, string> = {};
      for (const id of body.devices) {
        const d = devs.get(id);
        if (!d) { results[id] = "unknown_device"; continue; }
        const r = st.results.get(d.token) ?? "ok";
        if (r === "invalid") devs.delete(id);
        if (r === "ok") pushes.push({ id, kind: body.kind });
        results[id] = r;
      }
      return json(200, { results });
    }
    return json(404);
  }) as typeof fetch;
  return { devs, pushes, st, fetchFn };
}

describe.skipIf(!url)("push relay (D-084)", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  const base: any = { PUSH_RELAY_TOKEN: RELAY_TOKEN, PUSH_RELAY_URL: "https://push.example", APNS_SANDBOX: false };
  beforeAll(async () => { t = await setup(); });
  afterAll(async () => { await t.close(); });
  beforeEach(async () => { await t.reset(); await t.db.delete(relayDevices); });

  it("registers a token on first use, reuses its relay id and pushes through the relay", async () => {
    const r = fakeRelay();
    const p = createPusher(base, { db: t.db, fetch: r.fetchFn });
    expect(p.status).toEqual({ apns: "off", fcm: "off", relay: "ok" });
    expect(await p.send("apns", apnsTok(1), { type: "sync" })).toBe("ok");
    expect(await p.send("apns", apnsTok(1), { type: "assigned", title: "Nový úkol", body: "Byl ti přiřazen úkol." })).toBe("ok");
    expect(await p.send("fcm", "f1", { type: "sync" })).toBe("ok");
    expect(r.devs.size).toBe(2);
    expect(r.pushes.map((x) => x.kind.type)).toEqual(["sync", "assigned", "sync"]);
    expect(await t.db.select().from(relayDevices)).toHaveLength(2);
  });

  it("uses own keys for their platform and the relay only for the other one", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "relay-"));
    const key = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    writeFileSync(path.join(dir, "k.p8"), key);
    const apnsCalls: string[] = [];
    const r = fakeRelay();
    const p = createPusher({ ...base, APNS_KEY_ID: "K", APNS_TEAM_ID: "T", APNS_KEY_FILE: path.join(dir, "k.p8"), APNS_BUNDLE_ID: "cz.remio.app" },
      { db: t.db, fetch: r.fetchFn, apnsRequest: async (_h, headers) => { apnsCalls.push(headers[":path"]!); return { status: 200, body: "" }; } });
    expect(p.status).toEqual({ apns: "ok", fcm: "off", relay: "ok" });
    expect(await p.send("apns", apnsTok(2), { type: "sync" })).toBe("ok");
    expect(await p.send("fcm", "f2", { type: "sync" })).toBe("ok");
    expect(apnsCalls).toEqual([`/3/device/${apnsTok(2)}`]);
    expect([...r.devs.values()].map((d) => d.provider)).toEqual(["fcm"]);
  });

  it("registers again after the relay forgot the device, and forgets a dead token", async () => {
    const r = fakeRelay();
    const p = createPusher(base, { db: t.db, fetch: r.fetchFn });
    await p.send("fcm", "f3", { type: "sync" });
    r.devs.clear(); // removed on the relay after 90 days without a push
    expect(await p.send("fcm", "f3", { type: "sync" })).toBe("ok");
    expect(r.pushes).toHaveLength(2);
    r.st.results.set("f3", "invalid");
    expect(await p.send("fcm", "f3", { type: "sync" })).toBe("invalid");
    expect(await t.db.select().from(relayDevices)).toHaveLength(0);
  });

  it("reports the daily limit and the device limit as a warning, never as a dead token", async () => {
    const r = fakeRelay();
    const p = createPusher(base, { db: t.db, fetch: r.fetchFn });
    r.st.limited = true;
    expect(await p.send("fcm", "f4", { type: "sync" })).toBe("error");
    expect(p.status.relay).toBe("warn");
    r.st.limited = false;
    r.st.deviceLimit = 1;
    expect(await p.send("fcm", "f5", { type: "sync" })).toBe("error");
    expect(p.status.relay).toBe("warn");
    await p.check();
    expect(p.status.relay).toBe("warn"); // 1 of 1 devices used
  });

  it("counts pushes per day and keeps what the relay says about the instance (D-112)", async () => {
    await t.db.delete(pushDaily);
    const r = fakeRelay();
    const p = createPusher(base, { db: t.db, fetch: r.fetchFn });
    expect(p.info!()).toEqual({ channels: { apns: "relay", fcm: "relay" }, checked_at: null, relay: null });
    await p.send("fcm", "c1", { type: "sync" });
    await p.send("fcm", "c1", { type: "sync" });
    r.st.results.set("c2", "error");
    await p.send("fcm", "c2", { type: "sync" });
    r.st.results.set("c3", "invalid");
    await p.send("fcm", "c3", { type: "sync" });
    expect(await t.db.select().from(pushDaily)).toMatchObject([{ provider: "fcm", sent: 2, errors: 1 }]);
    await p.check();
    expect(p.info!().relay).toMatchObject({ plan: "free", limits: { devices: 15, pushes_per_day: 1000 }, usage: { pushes_today: 2 } });
    expect(p.info!().checked_at).not.toBeNull();

    const off = createPusher({ APNS_SANDBOX: false } as any, { db: t.db });
    await off.send("apns", apnsTok(9), { type: "sync" });
    expect(await t.db.select().from(pushDaily)).toHaveLength(1); // nothing to count without a channel
  });

  it("asks for sandbox APNs when the instance serves development builds", async () => {
    const r = fakeRelay();
    await createPusher({ ...base, APNS_SANDBOX: true }, { db: t.db, fetch: r.fetchFn }).send("apns", apnsTok(3), { type: "sync" });
    expect([...r.devs.values()][0]!.env).toBe("sandbox");
  });

  it("sweeps tokens of signed-out devices off the relay and keeps the active ones", async () => {
    const r = fakeRelay();
    const p = createPusher(base, { db: t.db, fetch: r.fetchFn });
    const a = await t.login("relay-a");
    const b = await t.login("relay-b");
    await t.db.update(devices).set({ pushProvider: "fcm", pushToken: "fa" }).where(eq(devices.id, a.device_id));
    await t.db.update(devices).set({ pushProvider: "fcm", pushToken: "fb" }).where(eq(devices.id, b.device_id));
    await p.send("fcm", "fa", { type: "sync" });
    await p.send("fcm", "fb", { type: "sync" });
    await t.call("POST", "/auth/logout", {}, b.access_token); // clears the push token of device b
    expect(await p.sweep!()).toBe(1);
    expect([...r.devs.values()].map((d) => d.token)).toEqual(["fa"]);
    expect((await t.db.select().from(relayDevices)).map((x) => x.token)).toEqual(["fa"]);
  });

  it("sends nothing without keys and without a relay token, and checks the token format", () => {
    expect(createPusher({ APNS_SANDBOX: false } as any, { db: t.db }).status).toEqual({ apns: "off", fcm: "off", relay: "off" });
    const env = { DATABASE_URL: "postgres://x@y/z", PUBLIC_URL: "https://r.example", TOKEN_SIGNING_KEY: "k".repeat(32) };
    expect(() => loadConfig({ ...env, PUSH_RELAY_TOKEN: "nope" })).toThrow("relay token");
    expect(loadConfig({ ...env, PUSH_RELAY_TOKEN: RELAY_TOKEN }).PUSH_RELAY_URL).toBe("https://push.remio.bitori.cz");
  });
});
