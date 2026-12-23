import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { relayDevices } from "../../db/schema.js";
import type { PushKind, PushResult } from "./index.js";

type PushProvider = "apns" | "fcm"; // UnifiedPush never goes through the relay (D-086)

export type RelayStatus = "ok" | "warn" | "down";
/** What GET /v1/instance of the relay says, from the last successful check. */
export type RelayInfo = {
  plan?: string; paid_until?: string | null;
  limits: { devices: number; pushes_per_day: number }; usage: { devices: number; pushes_today: number };
};
type Opts = { url: string; token: string; sandbox: boolean };

/**
 * Push through the remio push relay (D-084, remio-relay docs/DESIGN.md). The relay knows a device by its own id;
 * the id is looked up by push token and registered on first use, so no device lifecycle code has to know the relay.
 */
export function createRelay(o: Opts, db: Db, fetchFn: typeof fetch = fetch) {
  const base = o.url.replace(/\/$/, "");
  let status: RelayStatus = "ok";
  let info: (RelayInfo & { at: string }) | null = null;

  const api = async (method: string, path: string, body?: object) => {
    const r = await fetchFn(`${base}${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${o.token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: r.status === 204 ? null : await r.json().catch(() => null) as any };
  };

  const register = async (provider: PushProvider, token: string) => {
    const r = await api("POST", "/v1/devices", { provider, token, ...(provider === "apns" && o.sandbox ? { apns_env: "sandbox" } : {}) });
    if (r.status !== 200 && r.status !== 201) {
      if (r.status === 409) status = "warn"; // device limit of the relay plan
      return null;
    }
    const id = r.json.id as string;
    await db.insert(relayDevices).values({ provider, token, relayId: id })
      .onConflictDoUpdate({ target: [relayDevices.provider, relayDevices.token], set: { relayId: id } });
    return id;
  };
  const forget = (provider: PushProvider, token: string) =>
    db.delete(relayDevices).where(and(eq(relayDevices.provider, provider), eq(relayDevices.token, token)));

  const pushOnce = async (id: string, kind: PushKind) => {
    const r = await api("POST", "/v1/push", { devices: [id], kind });
    if (r.status === 429) { status = "warn"; return "error"; } // daily limit: dropped, reminders are local (D-006)
    if (r.status !== 200) return "error";
    return r.json.results[id] as string;
  };

  return {
    get status() { return status; },
    get info() { return info; },
    async send(provider: PushProvider, token: string, kind: PushKind): Promise<PushResult> {
      const [row] = await db.select({ id: relayDevices.relayId }).from(relayDevices)
        .where(and(eq(relayDevices.provider, provider), eq(relayDevices.token, token)));
      let id = row?.id ?? await register(provider, token);
      if (!id) return "error";
      let r = await pushOnce(id, kind);
      if (r === "unknown_device") { // the relay forgot it (90 days without a push): register again, once
        await forget(provider, token);
        if (!(id = await register(provider, token))) return "error";
        r = await pushOnce(id, kind);
      }
      if (r === "invalid") { await forget(provider, token); return "invalid"; }
      return r === "ok" ? "ok" : "error";
    },
    async check() {
      const r = await api("GET", "/v1/instance").catch(() => null);
      if (!r || r.status !== 200) { status = "down"; throw new Error(`relay check failed: ${r?.status ?? "unreachable"}`); }
      const { plan, paid_until, limits, usage } = r.json;
      info = { plan, paid_until, limits, usage, at: new Date().toISOString() };
      status = usage.devices >= limits.devices || usage.pushes_today >= limits.pushes_per_day ? "warn" : "ok";
    },
    /** Unregisters tokens no active device uses any more: logout, revocation, deleted account, rotated token. */
    async sweep() {
      const orphans = (await db.execute(sql`
        select r.provider, r.token, r.relay_id from relay_devices r where not exists (
          select 1 from devices d where d.revoked_at is null and d.push_provider = r.provider and d.push_token = r.token)
        limit 500`)).rows as { provider: PushProvider; token: string; relay_id: string }[];
      for (const o of orphans) {
        const r = await api("DELETE", `/v1/devices/${o.relay_id}`).catch(() => null);
        if (r && (r.status === 204 || r.status === 404)) await forget(o.provider, o.token);
      }
      return orphans.length;
    },
  };
}
