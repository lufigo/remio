import { createDecipheriv, createECDH, createPublicKey, createVerify, hkdfSync, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPusher } from "../src/lib/push/index.js";
import { createUnifiedPush, isPublicAddress, safeLookup, type Post } from "../src/lib/push/unifiedpush.js";
import { vapidPublic } from "../src/lib/push/vapid-store.js";
import { encrypt, newVapidPrivate, vapidAuth, vapidKey } from "../src/lib/push/webpush.js";
import { setup, url } from "./helpers.js";

const b = (s: string) => Buffer.from(s, "base64url");

/** Receiver side of RFC 8291, to check what the server produces. */
function decrypt(msg: Buffer, uaPrivate: Buffer, authSecret: Buffer) {
  const salt = msg.subarray(0, 16), idlen = msg[20]!, asPublic = msg.subarray(21, 21 + idlen), body = msg.subarray(21 + idlen);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(uaPrivate);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(asPublic), authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(body.subarray(body.length - 16));
  const plain = Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]);
  expect(plain.at(-1)).toBe(2); // last-record delimiter
  return plain.subarray(0, -1).toString();
}

const receiver = () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { priv: ecdh.getPrivateKey(), auth, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } };
};

describe("Web Push encryption and VAPID (D-086)", () => {
  it("matches the example of RFC 8291 Appendix A", () => {
    const out = encrypt(b("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24"), {
      p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    }, { asPrivate: b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), salt: b("DGv6ra1nlYgDCS1FRnbzlw") });
    expect(out.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });

  it("encrypts for a random receiver so that it decrypts, with a fresh key and salt each time", () => {
    const r = receiver();
    const a = encrypt(Buffer.from('{"type":"sync"}'), r.keys), c = encrypt(Buffer.from('{"type":"sync"}'), r.keys);
    expect(decrypt(a, r.priv, r.auth)).toBe('{"type":"sync"}');
    expect(a.subarray(0, 16).equals(c.subarray(0, 16))).toBe(false);
    expect(() => encrypt(Buffer.from("x"), { p256dh: "AAAA", auth: r.keys.auth })).toThrow("invalid receiver keys");
  });

  it("signs a VAPID token for the endpoint origin that verifies with the public key", () => {
    const v = vapidKey(newVapidPrivate());
    const h = vapidAuth(v, "https://ntfy.sh/upAbc?up=1", "https://remio.example", 1_800_000_000_000);
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h)!;
    expect(m[4]).toBe(v.publicKey);
    expect(JSON.parse(b(m[2]!).toString())).toEqual({ aud: "https://ntfy.sh", exp: 1_800_000_000 + 43200, sub: "https://remio.example" });
    const pub = b(v.publicKey);
    const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") } });
    expect(createVerify("SHA256").update(`${m[1]}.${m[2]}`).verify({ key, dsaEncoding: "ieee-p1363" }, b(m[3]!))).toBe(true);
  });
});

describe("UnifiedPush endpoint safety (D-086)", () => {
  it("tells public from private and special addresses", () => {
    for (const ip of ["1.1.1.1", "159.69.1.2", "2a01:4f8::1", "::ffff:8.8.8.8"]) expect(isPublicAddress(ip)).toBe(true);
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0",
      "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "224.0.0.1", "not-an-ip"]) expect(isPublicAddress(ip)).toBe(false);
  });

  const resolve = (map: Record<string, string[]>) => (async (h: string) => (map[h] ?? []).map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))) as any;
  const run = (lookup: ReturnType<typeof safeLookup>, host: string, all = false) =>
    new Promise<any>((res) => lookup(host, { all } as any, (err: any, a: any, f?: any) => res(err ? { err: err.code } : all ? a : { a, f })));

  it("connects only to an address that passed the check, unless the host is allowed", async () => {
    const lookup = safeLookup(["ntfy.lan"], resolve({ "ntfy.sh": ["10.0.0.5", "159.69.1.2"], "evil.example": ["127.0.0.1"], "ntfy.lan": ["192.168.1.5"] }));
    expect(await run(lookup, "ntfy.sh")).toEqual({ a: "159.69.1.2", f: 4 });
    expect(await run(lookup, "ntfy.sh", true)).toEqual([{ address: "159.69.1.2", family: 4 }]);
    expect(await run(lookup, "evil.example")).toEqual({ err: "ENOTPUBLIC" });
    expect(await run(lookup, "ntfy.lan")).toEqual({ a: "192.168.1.5", f: 4 });
  });

  const fakePost = (status: number | Error) => {
    const calls: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
    const post: Post = async (u, headers, body) => { calls.push({ url: u.href, headers, body }); if (status instanceof Error) throw status; return status; };
    return { calls, post };
  };
  const tokenFor = (r: ReturnType<typeof receiver>, endpoint = "https://ntfy.sh/up123") => JSON.stringify({ endpoint, ...r.keys });

  it("posts an encrypted, VAPID-signed message and maps the answers", async () => {
    const r = receiver();
    const priv = newVapidPrivate();
    const { calls, post } = fakePost(201);
    const up = createUnifiedPush({ vapidPrivate: async () => priv, subject: "https://remio.example", allowHosts: [] }, post);
    expect(await up.send(tokenFor(r), { type: "assigned", title: "Nový úkol", body: "Byl ti přiřazen úkol." })).toBe("ok");
    expect(calls[0]!.url).toBe("https://ntfy.sh/up123");
    expect(calls[0]!.headers).toMatchObject({ "content-encoding": "aes128gcm", urgency: "high", ttl: "86400" });
    expect(calls[0]!.headers.authorization).toContain(`k=${vapidKey(priv).publicKey}`);
    expect(JSON.parse(decrypt(calls[0]!.body, r.priv, r.auth))).toEqual({ type: "assigned", title: "Nový úkol", body: "Byl ti přiřazen úkol." });
    const at = async (status: number | Error) =>
      createUnifiedPush({ vapidPrivate: async () => priv, subject: "s", allowHosts: [] }, fakePost(status).post).send(tokenFor(r), { type: "sync" });
    expect([await at(410), await at(404), await at(500), await at(302), await at(new Error("timeout"))]).toEqual(["invalid", "invalid", "error", "error", "error"]);
    expect(await at(Object.assign(new Error("x"), { code: "ENOTPUBLIC" }))).toBe("invalid");
  });

  it("drops a malformed or non-https token without sending", async () => {
    const { calls, post } = fakePost(201);
    const up = createUnifiedPush({ vapidPrivate: async () => newVapidPrivate(), subject: "s", allowHosts: [] }, post);
    expect(await up.send("not json", { type: "sync" })).toBe("invalid");
    expect(await up.send(tokenFor(receiver(), "http://ntfy.sh/x"), { type: "sync" })).toBe("invalid");
    // an address in the URL skips the DNS check of the connection, so it is checked before sending
    for (const ep of ["https://127.0.0.1/up", "https://[::1]/up", "https://10.0.0.8:8443/up", "https://2130706433/up"]) {
      expect(await up.send(tokenFor(receiver(), ep), { type: "sync" }), ep).toBe("invalid");
    }
    expect(calls).toHaveLength(0);
    const lan = createUnifiedPush({ vapidPrivate: async () => newVapidPrivate(), subject: "s", allowHosts: ["192.168.1.5"] }, post);
    expect(await lan.send(tokenFor(receiver(), "https://192.168.1.5/up"), { type: "sync" })).toBe("ok");
    expect(calls).toHaveLength(1);
  });
});

describe.skipIf(!url)("UnifiedPush devices (D-086)", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { t = await setup(); });
  afterAll(async () => { await t.close(); });
  beforeEach(async () => { await t.reset(); await t.pool.query("delete from app_settings where key = 'push.vapid_private'"); });

  it("hands out one stable VAPID public key", async () => {
    const s = await t.login("up-a");
    const a = await t.call("GET", "/me/push/vapid", undefined, s.access_token);
    expect(a.body.public_key).toMatch(/^B[\w-]{86}$/);
    expect((await t.call("GET", "/me/push/vapid", undefined, s.access_token)).body).toEqual(a.body);
    expect(await vapidPublic(t.db)).toBe(a.body.public_key);
    expect((await t.call("GET", "/me/push/vapid")).status).toBe(401);
  });

  it("stores a UnifiedPush subscription and pushes to it, never through the relay", async () => {
    const s = await t.login("up-b");
    const r = receiver();
    const bad = await t.call("PUT", `/me/devices/${s.device_id}/push-token`, { provider: "unifiedpush", token: { endpoint: "http://ntfy.sh/x", ...r.keys } }, s.access_token);
    expect(bad.status).toBe(400);
    const ok = await t.call("PUT", `/me/devices/${s.device_id}/push-token`, { provider: "unifiedpush", token: { endpoint: "https://ntfy.sh/up9", ...r.keys } }, s.access_token);
    expect(ok.status).toBe(204);
    const [row] = (await t.pool.query("select push_provider, push_token from devices where id = $1", [s.device_id])).rows;
    expect(row.push_provider).toBe("unifiedpush");
    const { calls, post } = (() => { const c: any[] = []; return { calls: c, post: (async (u: URL, _h: any, body: Buffer) => { c.push({ u: u.href, body }); return 201; }) as Post }; })();
    const relayCalls: string[] = [];
    const p = createPusher({ PUBLIC_URL: "https://remio.example", UNIFIEDPUSH_ALLOW_HOSTS: [], PUSH_RELAY_TOKEN: "rr_" + "a".repeat(43), PUSH_RELAY_URL: "https://push.example", APNS_SANDBOX: false } as any,
      { db: t.db, upPost: post, fetch: (async (u: string) => { relayCalls.push(u); return new Response("{}", { status: 500 }); }) as any });
    expect(await p.send("unifiedpush", row.push_token, { type: "sync" })).toBe("ok");
    expect(calls[0].u).toBe("https://ntfy.sh/up9");
    expect(decrypt(calls[0].body, r.priv, r.auth)).toBe('{"type":"sync"}');
    expect(relayCalls).toEqual([]);
  });
});
