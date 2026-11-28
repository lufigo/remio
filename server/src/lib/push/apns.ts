import { createSign } from "node:crypto";
import http2 from "node:http2";
import type { PushKind, PushResult } from "./index.js";

export type ApnsRequest = (host: string, headers: Record<string, string>, body: string) => Promise<{ status: number; body: string }>;
export type ApnsOpts = { keyId: string; teamId: string; key: string; bundleId: string; sandbox: boolean };

const TOKEN_RE = /^[0-9a-fA-F]{32,200}$/; // the token goes into the request path, never trust its shape
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function createApns(o: ApnsOpts, request: ApnsRequest = h2Request) {
  const host = o.sandbox ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  let jwt: { v: string; at: number } | undefined;
  const bearer = (now = Date.now()) => {
    if (!jwt || now - jwt.at > 50 * 60_000) { // APNs wants a fresh provider token every 20-60 minutes
      const body = `${b64({ alg: "ES256", kid: o.keyId })}.${b64({ iss: o.teamId, iat: Math.floor(now / 1000) })}`;
      const sig = createSign("SHA256").update(body).sign({ key: o.key, dsaEncoding: "ieee-p1363" }).toString("base64url");
      jwt = { v: `${body}.${sig}`, at: now };
    }
    return jwt.v;
  };
  return {
    async check() { bearer(); },
    async send(token: string, kind: PushKind): Promise<PushResult> {
      if (!TOKEN_RE.test(token)) return "invalid";
      const alert = kind.type === "assigned";
      // silent push carries no task data; the alert is generic text only (privacy: Apple sees no content)
      const payload = kind.type === "assigned"
        ? { aps: { alert: { title: kind.title, body: kind.body }, sound: "default" }, type: "assigned" }
        : { aps: { "content-available": 1 }, type: "sync" };
      const res = await request(host, {
        ":method": "POST", ":path": `/3/device/${token}`, authorization: `bearer ${bearer()}`,
        "apns-topic": o.bundleId, "apns-push-type": alert ? "alert" : "background",
        "apns-priority": alert ? "10" : "5", "content-type": "application/json",
      }, JSON.stringify(payload));
      if (res.status === 200) return "ok";
      let reason = "";
      try { reason = JSON.parse(res.body).reason ?? ""; } catch { /* empty body */ }
      if (reason === "ExpiredProviderToken") jwt = undefined;
      return res.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered" ? "invalid" : "error";
    },
  };
}

const sessions = new Map<string, http2.ClientHttp2Session>();
function h2Request(host: string, headers: Record<string, string>, body: string) {
  let s = sessions.get(host);
  if (!s || s.closed || s.destroyed) {
    const fresh = http2.connect(`https://${host}`);
    const drop = () => { if (sessions.get(host) === fresh) sessions.delete(host); };
    fresh.on("error", drop).on("close", drop);
    fresh.unref();
    sessions.set(host, (s = fresh));
  }
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = s!.request(headers);
    req.setTimeout(10_000, () => req.close(http2.constants.NGHTTP2_CANCEL));
    let status = 0;
    const chunks: Buffer[] = [];
    req.on("response", (h) => { status = Number(h[":status"]); });
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString() }));
    req.on("error", reject);
    req.end(body);
  });
}
