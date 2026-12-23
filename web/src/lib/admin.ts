import { i18n, t } from "./i18n.svelte";

export const ta = (k: string, ...a: string[]) => t(`adm_${k}` as never, ...a);
export type Page = "overview" | "users" | "auth" | "calendar" | "devices" | "links" | "backup";
export const PAGES: Page[] = ["overview", "users", "auth", "calendar", "devices", "links", "backup"];

export type Stats = {
  users: number; users_active: number; users_blocked: number; tasks: number; done_tasks: number;
  attachments_bytes: number | null; disk_total_bytes: number | null; pending_purge: number; next_purge_at: string | null;
  last_sync: { at: string; device: string; user: string } | null; last_cleanup: { at: string; rows: number } | null;
  last_backup_at: string | null; services: Record<string, "ok" | "warn" | "down">; version: string; push: Push;
};
export type Push = {
  channels: Record<"apns" | "fcm", "own" | "relay" | "off">; down: ("apns" | "fcm")[]; checked_at: string | null;
  relay: {
    status: "ok" | "warn" | "down";
    info: { at: string; plan?: string; paid_until?: string | null; limits: { devices: number; pushes_per_day: number }; usage: { devices: number; pushes_today: number } } | null;
  } | null;
  devices: { apns: number; fcm: number; unifiedpush: number; none: number };
  days: { day: string; sent: number; errors: number }[];
};
export type AdminUser = {
  id: string; display_name: string; email: string | null; has_password: boolean; oidc: boolean;
  role: "admin" | "user"; status: "active" | "blocked"; lists: number; devices: number; last_seen_at: string | null;
};
export type AuthState = { local: boolean; registration: boolean; verify_email: boolean; oidc: { name: string; issuer: string } | null; smtp: boolean; can_disable_local: boolean };
export type Invite = { id: string; email: string; name: string | null; expires_at: string; created_at: string };
/** Admin error message for an API error code, with a generic fallback. */
export const errText = (code: string) => (t(`adm_err_${code}` as never) as string | undefined) ?? ta("error");
export type AdminDevice = { id: string; name: string; platform: string; user_display_name: string; push_provider: string; app_version: string | null; last_sync_at: string | null };

export function bytes(n: number | null) {
  if (n == null) return ta("none");
  const u = ["B", "kB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${new Intl.NumberFormat(i18n.lang, { maximumFractionDigits: n < 10 && i ? 1 : 0 }).format(n)} ${u[i]}`;
}
export function rel(iso: string | null) {
  if (!iso) return ta("never");
  const s = (+new Date(iso) - Date.now()) / 1000;
  const f = new Intl.RelativeTimeFormat(i18n.lang, { numeric: "auto" });
  for (const [unit, sec] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const) if (Math.abs(s) >= sec) return f.format(Math.round(s / sec), unit);
  return f.format(Math.round(s), "second");
}
export const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat(i18n.lang, { dateStyle: "medium" }).format(new Date(iso)) : ta("none"));
