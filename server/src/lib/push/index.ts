import { readFileSync } from "node:fs";
import type { Config } from "../../config.js";
import { createApns, type ApnsRequest } from "./apns.js";
import { createFcm } from "./fcm.js";
import { createRelay, type RelayInfo } from "./relay.js";
import { createUnifiedPush, type Post } from "./unifiedpush.js";
import { vapidPrivate } from "./vapid-store.js";
import type { Db } from "../../db/index.js";
import { pushDaily } from "../../db/schema.js";
import { sql } from "drizzle-orm";

/** `assigned` and `calendar` are visible alerts with generic text only (D-023, D-095); `sync` is silent. */
export type PushKind = { type: "sync" } | { type: "assigned" | "calendar"; title: string; body: string };
export type PushResult = "ok" | "invalid" | "error";
export type PushProvider = "apns" | "fcm" | "unifiedpush";
export type PushStatus = "off" | "ok" | "down" | "warn";

export type PushInfo = {
  channels: Record<"apns" | "fcm", "own" | "relay" | "off">;
  checked_at: string | null;
  relay: (RelayInfo & { at: string }) | null;
};

export interface Pusher {
  info?(): PushInfo;
  send(provider: PushProvider, token: string, kind: PushKind): Promise<PushResult>;
  check(): Promise<void>;
  /** Unregisters tokens of gone devices on the relay; absent without a relay. */
  sweep?(): Promise<number>;
  status: Record<"apns" | "fcm" | "relay", PushStatus>; // for the admin overview (stage 6)
}

/**
 * Reads key files at startup, so a wrong path fails fast instead of at the first reminder.
 * Per platform (D-084): own keys send directly, otherwise the relay if PUSH_RELAY_TOKEN is set, otherwise no push.
 */
export function createPusher(c: Config, deps: { db?: Db; apnsRequest?: ApnsRequest; fetch?: typeof fetch; upPost?: Post } = {}): Pusher {
  const direct = {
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
  // UnifiedPush goes straight to the endpoint the device chose, never through the relay (D-086)
  const db = deps.db;
  const up = db
    ? createUnifiedPush({ vapidPrivate: () => vapidPrivate(db), subject: c.PUBLIC_URL, allowHosts: c.UNIFIEDPUSH_ALLOW_HOSTS }, deps.upPost)
    : undefined;
  const needsRelay = !direct.apns || !direct.fcm;
  const relay = needsRelay && c.PUSH_RELAY_TOKEN && deps.db
    ? createRelay({ url: c.PUSH_RELAY_URL, token: c.PUSH_RELAY_TOKEN, sandbox: c.APNS_SANDBOX }, deps.db, deps.fetch)
    : undefined;
  const status: Pusher["status"] = { apns: direct.apns ? "ok" : "off", fcm: direct.fcm ? "ok" : "off", relay: relay ? "ok" : "off" };
  const channel = (p: "apns" | "fcm") => (direct[p] ? "own" : relay ? "relay" : "off") as "own" | "relay" | "off";
  // a dead token ("invalid") is neither: it is removed and never counted again
  const count = async (provider: PushProvider, r: PushResult) => {
    if (!db || r === "invalid") return;
    const sent = r === "ok" ? 1 : 0;
    await db.insert(pushDaily).values({ day: new Date().toISOString().slice(0, 10), provider, sent, errors: 1 - sent })
      .onConflictDoUpdate({
        target: [pushDaily.day, pushDaily.provider],
        set: { sent: sql`${pushDaily.sent} + ${sent}`, errors: sql`${pushDaily.errors} + ${1 - sent}` },
      }).catch(() => {}); // statistics must never fail a push
  };
  const deliver = async (provider: PushProvider, token: string, kind: PushKind): Promise<PushResult> => {
    try {
      if (provider === "unifiedpush") return up ? await up.send(token, kind) : "error";
      const own = direct[provider];
      if (own) return await own.send(token, kind);
      if (!relay) return "error";
      const r = await relay.send(provider, token, kind);
      status.relay = relay.status;
      return r;
    } catch { return "error"; }
  };
  let checkedAt: string | null = null;
  return {
    status,
    info: () => ({ channels: { apns: channel("apns"), fcm: channel("fcm") }, checked_at: checkedAt, relay: relay?.info ?? null }),
    async send(provider, token, kind) {
      const r = await deliver(provider, token, kind);
      // a platform that is switched off sends nothing, so there is nothing to count
      if (provider === "unifiedpush" ? up : channel(provider) !== "off") await count(provider, r);
      return r;
    },
    async check() {
      for (const p of ["apns", "fcm"] as const) {
        if (!direct[p]) continue;
        status[p] = await direct[p]!.check().then(() => "ok" as const, () => "down" as const);
      }
      if (relay) { await relay.check().catch(() => {}); status.relay = relay.status; }
      checkedAt = new Date().toISOString();
    },
    ...(relay ? { sweep: async () => { const n = await relay.sweep(); status.relay = relay.status; return n; } } : {}),
  };
}
