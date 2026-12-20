import { inArray } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { appSettings } from "../../db/schema.js";

/** Calendar switches and limits an admin sets in the administration (D-096). */
export type CalendarSettings = {
  icsExport: boolean; importMaxMb: number;
  // stage 2 (D-093): subscriptions (later CalDAV too), how many per user, and the shortest refresh interval
  external: boolean; subscriptionsMax: number; refreshMinMin: number;
  // stage 3 (D-105): remio as a CalDAV server for calendar apps
  caldavServer: boolean;
  // stage 3 (D-107): invitations by e-mail; they also need SMTP
  imip: boolean;
  // stage 3 (D-097, D-108): busy time of others in Najít čas, and booking pages (these also need SMTP)
  freeBusy: boolean; bookings: boolean;
};
const KEYS = {
  icsExport: "calendar_ics_export", importMaxMb: "calendar_import_max_mb",
  external: "calendar_external", subscriptionsMax: "calendar_subscriptions_max", refreshMinMin: "calendar_refresh_min_min",
  caldavServer: "calendar_caldav_server", imip: "calendar_imip",
  freeBusy: "calendar_free_busy", bookings: "calendar_bookings",
} as const;
const DEFAULTS: CalendarSettings = { icsExport: true, importMaxMb: 20, external: true, subscriptionsMax: 20, refreshMinMin: 15, caldavServer: true, imip: true, freeBusy: true, bookings: true };
/** The most an admin may allow: the file travels as JSON, and the proxy in front (Caddy, NPM) takes 30 MB at most. */
export const IMPORT_HARD_MAX_MB = 25;
/** Refresh intervals a subscription may have, in minutes (D-093: 15 min to 1 day, 1 h by default). */
export const REFRESH_RANGE = { min: 15, max: 1440, default: 60 } as const;
export const SUBSCRIPTIONS_HARD_MAX = 200;

export async function calendarSettings(db: Pick<Db, "select">): Promise<CalendarSettings> {
  const rows = await db.select().from(appSettings).where(inArray(appSettings.key, Object.values(KEYS)));
  const get = (k: keyof CalendarSettings) => rows.find((r) => r.key === KEYS[k])?.value;
  const flag = (k: "icsExport" | "external" | "caldavServer" | "imip" | "freeBusy" | "bookings") => (get(k) === undefined ? DEFAULTS[k] : get(k) === "on");
  const int = (k: "importMaxMb" | "subscriptionsMax" | "refreshMinMin", lo: number, hi: number) => {
    const n = Number(get(k));
    return Number.isInteger(n) && n >= lo && n <= hi ? n : DEFAULTS[k];
  };
  return {
    icsExport: flag("icsExport"),
    importMaxMb: int("importMaxMb", 1, IMPORT_HARD_MAX_MB),
    external: flag("external"),
    subscriptionsMax: int("subscriptionsMax", 0, SUBSCRIPTIONS_HARD_MAX),
    refreshMinMin: int("refreshMinMin", REFRESH_RANGE.min, REFRESH_RANGE.max),
    caldavServer: flag("caldavServer"),
    imip: flag("imip"),
    freeBusy: flag("freeBusy"),
    bookings: flag("bookings"),
  };
}

export async function setCalendarSettings(db: Db, patch: Partial<CalendarSettings>) {
  for (const [k, v] of Object.entries(patch) as [keyof CalendarSettings, boolean | number | undefined][]) {
    if (v === undefined) continue;
    const value = typeof v === "boolean" ? (v ? "on" : "off") : String(v);
    await db.insert(appSettings).values({ key: KEYS[k], value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
  }
}
