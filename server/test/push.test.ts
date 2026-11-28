import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createApns } from "../src/lib/push/apns.js";
import { createFcm } from "../src/lib/push/fcm.js";

const tok = "ab".repeat(32);
const decode = (jwt: string) => {
  const [h, p, s] = jwt.split(".") as [string, string, string];
  return { header: JSON.parse(Buffer.from(h, "base64url").toString()), claims: JSON.parse(Buffer.from(p, "base64url").toString()), signed: `${h}.${p}`, sig: Buffer.from(s, "base64url") };
};

describe("APNs client", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const key = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const mk = (respond: (h: any) => { status: number; body: string } = () => ({ status: 200, body: "" })) => {
    const calls: { host: string; headers: any; body: any }[] = [];
    const c = createApns({ keyId: "KEY1", teamId: "TEAM1", key, bundleId: "cz.remio", sandbox: true },
      async (host, headers, body) => { calls.push({ host, headers, body: JSON.parse(body) }); return respond(headers); });
    return { c, calls };
  };

  it("sends a silent push with a valid ES256 provider token and no content", async () => {
    const { c, calls } = mk();
    expect(await c.send(tok, { type: "sync" })).toBe("ok");
    const [call] = calls;
    expect(call!.host).toBe("api.sandbox.push.apple.com");
    expect(call!.headers).toMatchObject({ ":path": `/3/device/${tok}`, "apns-topic": "cz.remio", "apns-push-type": "background", "apns-priority": "5" });
    expect(call!.body).toEqual({ aps: { "content-available": 1 }, type: "sync" });
    const jwt = decode(call!.headers.authorization.replace("bearer ", ""));
    expect(jwt.header).toEqual({ alg: "ES256", kid: "KEY1" });
    expect(jwt.claims.iss).toBe("TEAM1");
    expect(createVerify("SHA256").update(jwt.signed).verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, jwt.sig)).toBe(true);
  });

  it("sends the assignment alert as a generic alert", async () => {
    const { c, calls } = mk();
    await c.send(tok, { type: "assigned", title: "Nový úkol", body: "Byl ti přiřazen úkol." });
    expect(calls[0]!.headers).toMatchObject({ "apns-push-type": "alert", "apns-priority": "10" });
    expect(calls[0]!.body.aps.alert).toEqual({ title: "Nový úkol", body: "Byl ti přiřazen úkol." });
  });

  it("never lets a malformed token reach the request path", async () => {
    const { c, calls } = mk();
    expect(await c.send("../../v2/evil?x=", { type: "sync" })).toBe("invalid");
    expect(calls).toHaveLength(0);
  });

  it("maps responses: 410 and BadDeviceToken invalid, others error", async () => {
    expect(await mk(() => ({ status: 410, body: "" })).c.send(tok, { type: "sync" })).toBe("invalid");
    expect(await mk(() => ({ status: 400, body: '{"reason":"BadDeviceToken"}' })).c.send(tok, { type: "sync" })).toBe("invalid");
    expect(await mk(() => ({ status: 429, body: '{"reason":"TooManyRequests"}' })).c.send(tok, { type: "sync" })).toBe("error");
    expect(await mk(() => ({ status: 500, body: "not json" })).c.send(tok, { type: "sync" })).toBe("error");
  });
});

describe("FCM client", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = { project_id: "proj", client_email: "svc@proj.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) as string };
  const mk = (sendStatus = 200) => {
    const calls: { url: string; init: any }[] = [];
    const f = (async (url: string, init: any) => {
      calls.push({ url, init });
      if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "AT", expires_in: 3600 }), { status: 200 });
      return new Response("{}", { status: sendStatus });
    }) as unknown as typeof fetch;
    return { c: createFcm(sa, f), calls };
  };

  it("exchanges a signed RS256 assertion once and reuses the access token", async () => {
    const { c, calls } = mk();
    expect(await c.send("T".repeat(30), { type: "sync" })).toBe("ok");
    expect(await c.send("T".repeat(30), { type: "sync" })).toBe("ok");
    expect(calls.map((x) => x.url.includes("oauth2"))).toEqual([true, false, false]);
    const assertion = new URLSearchParams(calls[0]!.init.body).get("assertion")!;
    const jwt = decode(assertion);
    expect(jwt.claims).toMatchObject({ iss: "svc@proj.iam", scope: "https://www.googleapis.com/auth/firebase.messaging" });
    expect(createVerify("RSA-SHA256").update(jwt.signed).verify(publicKey, jwt.sig)).toBe(true);
    expect(calls[1]!.url).toBe("https://fcm.googleapis.com/v1/projects/proj/messages:send");
    expect(calls[1]!.init.headers.authorization).toBe("Bearer AT");
    expect(JSON.parse(calls[1]!.init.body)).toEqual({ message: { token: "T".repeat(30), data: { type: "sync" }, android: { priority: "HIGH" } } });
  });

  it("sends the assignment as a notification and maps errors", async () => {
    const { c, calls } = mk();
    await c.send("T".repeat(30), { type: "assigned", title: "New task", body: "A task was assigned to you." });
    expect(JSON.parse(calls[1]!.init.body).message.notification).toEqual({ title: "New task", body: "A task was assigned to you." });
    expect(await mk(404).c.send("T".repeat(30), { type: "sync" })).toBe("invalid");
    expect(await mk(500).c.send("T".repeat(30), { type: "sync" })).toBe("error");
  });
});

describe("push config", () => {
  const env = {
    DATABASE_URL: "postgres://u:p@db/x", PUBLIC_URL: "https://a.example", OIDC_ISSUER: "https://id.example",
    OIDC_CLIENT_ID: "remio", OIDC_CLIENT_SECRET: "s3cret", TOKEN_SIGNING_KEY: "k".repeat(32),
  };
  it("requires the APNs settings together", () => {
    expect(() => loadConfig({ ...env, APNS_KEY_ID: "x" })).toThrow(/set together/);
    expect(loadConfig({ ...env, APNS_KEY_ID: "a", APNS_TEAM_ID: "b", APNS_KEY_FILE: "/k.p8", APNS_BUNDLE_ID: "c" }).PUSH_MIN_GAP_MS).toBe(30000);
  });
});
