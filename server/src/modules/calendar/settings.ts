import { inArray } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { appSettings } from "../../db/schema.js";

/** Calendar switches and limits an admin sets in the administration (D-096). */
export type CalendarSettings = { icsExport: boolean; importMaxMb: number };
const KEYS = { icsExport: "calendar_ics_export", importMaxMb: "calendar_import_max_mb" } as const;
const DEFAULTS: CalendarSettings = { icsExport: true, importMaxMb: 20 };
/** The most an admin may allow: the file travels as JSON, and the proxy in front (Caddy, NPM) takes 30 MB at most. */
export const IMPORT_HARD_MAX_MB = 25;

export async function calendarSettings(db: Db): Promise<CalendarSettings> {
  const rows = await db.select().from(appSettings).where(inArray(appSettings.key, Object.values(KEYS)));
  const get = (k: keyof CalendarSettings) => rows.find((r) => r.key === KEYS[k])?.value;
  const mb = Number(get("importMaxMb"));
  return {
    icsExport: get("icsExport") === undefined ? DEFAULTS.icsExport : get("icsExport") === "on",
    importMaxMb: Number.isInteger(mb) && mb >= 1 && mb <= IMPORT_HARD_MAX_MB ? mb : DEFAULTS.importMaxMb,
  };
}

export async function setCalendarSettings(db: Db, patch: Partial<CalendarSettings>) {
  for (const [k, v] of Object.entries(patch) as [keyof CalendarSettings, boolean | number | undefined][]) {
    if (v === undefined) continue;
    const value = typeof v === "boolean" ? (v ? "on" : "off") : String(v);
    await db.insert(appSettings).values({ key: KEYS[k], value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
  }
}
