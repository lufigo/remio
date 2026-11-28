import { readFileSync } from "node:fs";
import type { Config } from "../../config.js";
import { createApns, type ApnsRequest } from "./apns.js";
import { createFcm } from "./fcm.js";

export type PushKind = { type: "sync" } | { type: "assigned"; title: string; body: string };
export type PushResult = "ok" | "invalid" | "error";
export type PushProvider = "apns" | "fcm";
export type PushStatus = "off" | "ok" | "down";

export interface Pusher {
  send(provider: PushProvider, token: string, kind: PushKind): Promise<PushResult>;
  check(): Promise<void>;
  status: Record<PushProvider, PushStatus>; // for the admin overview (stage 6)
}

/** Reads key files at startup, so a wrong path fails fast instead of at the first reminder. */
export function createPusher(c: Config, deps: { apnsRequest?: ApnsRequest; fetch?: typeof fetch } = {}): Pusher {
  const clients = {
    apns: c.APNS_KEY_ID && c.APNS_TEAM_ID && c.APNS_KEY_FILE && c.APNS_BUNDLE_ID
      ? createApns({
          keyId: c.APNS_KEY_ID, teamId: c.APNS_TEAM_ID, bundleId: c.APNS_BUNDLE_ID,
          key: readFileSync(c.APNS_KEY_FILE, "utf8"), sandbox: c.APNS_SANDBOX,
        }, deps.apnsRequest)
      : undefined,
    fcm: c.FCM_SERVICE_ACCOUNT_FILE
      ? createFcm(JSON.parse(readFileSync(c.FCM_SERVICE_ACCOUNT_FILE, "utf8")), deps.fetch)
      : undefined,
  };
  const status: Pusher["status"] = { apns: clients.apns ? "ok" : "off", fcm: clients.fcm ? "ok" : "off" };
  return {
    status,
    async send(provider, token, kind) {
      const client = clients[provider];
      if (!client) return "error";
      try { return await client.send(token, kind); } catch { return "error"; }
    },
    async check() {
      for (const p of ["apns", "fcm"] as const) {
        if (!clients[p]) continue;
        status[p] = await clients[p]!.check().then(() => "ok" as const, () => "down" as const);
      }
    },
  };
}
