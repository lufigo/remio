import { createSign } from "node:crypto";
import type { PushKind, PushResult } from "./index.js";

export type FcmAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

export function createFcm(sa: FcmAccount, fetchFn: typeof fetch = fetch) {
  const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  if (!tokenUri.startsWith("https://")) throw new Error("FCM token_uri must be https");
  let access: { v: string; exp: number } | undefined;

  async function accessToken(now = Date.now()) {
    if (access && access.exp - 60_000 > now) return access.v;
    const iat = Math.floor(now / 1000);
    const body = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: sa.client_email, scope: SCOPE, aud: tokenUri, iat, exp: iat + 3600 })}`;
    const sig = createSign("RSA-SHA256").update(body).sign(sa.private_key).toString("base64url");
    const r = await fetchFn(tokenUri, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${body}.${sig}` }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`fcm oauth failed: ${r.status}`);
    const j = (await r.json()) as { access_token: string; expires_in: number };
    access = { v: j.access_token, exp: now + j.expires_in * 1000 };
    return access.v;
  }

  return {
    async check() { await accessToken(); },
    async send(token: string, kind: PushKind): Promise<PushResult> {
      const message = kind.type === "assigned"
        ? { token, data: { type: "assigned" }, notification: { title: kind.title, body: kind.body },
            android: { priority: "HIGH", notification: { channel_id: "assigned" } } }
        : { token, data: { type: "sync" }, android: { priority: "HIGH" } };
      const r = await fetchFn(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
        method: "POST", headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
        body: JSON.stringify({ message }), signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) return "ok";
      if (r.status === 401) access = undefined;
      return r.status === 404 ? "invalid" : "error"; // 404 UNREGISTERED: the app was uninstalled or the token rotated
    },
  };
}
