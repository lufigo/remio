import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/**
 * cal-core (D-098) as WebAssembly: the same recurrence and time-zone rules as the native clients.
 * Built by remio-core/cal-core/tools/build-wasm.sh; the Docker image copies pkg/node next to the server.
 */
type Raw = {
  expand(i: string): string; bounds(i: string): string; validate(i: string): string; describe(i: string): string;
  ics_parse(i: string): string; ics_write(i: string): string; holidays(i: string): string; holiday_regions(i: string): string;
};
export type Holiday = { date: string; key: string; name: string; day_off: boolean };

export type SeriesIn = {
  start: string; start_tz?: string | null; end: string; end_tz?: string | null;
  rrule?: string | null; rdates?: string[]; exdates?: string[];
};
export type Bounds = { start_utc: string; end_utc: string | null };
export type Occurrence = {
  recurrence_id: string; start: string; start_tz: string | null; end: string; end_tz: string | null;
  start_utc: string; end_utc: string; override_id: string | null;
};

/** One VEVENT as cal-core reads and writes it (cal-core/src/ical/mod.rs); names match the sync fields. */
export type IcsEvent = {
  uid: string; recurrence_id: string | null; title: string; location: string | null; notes: string;
  url: string | null; conference_url: string | null;
  start: string; start_tz: string | null; end: string; end_tz: string | null;
  rrule: string | null; rdates: string[]; exdates: string[];
  status: "confirmed" | "tentative" | "cancelled"; transparency: "busy" | "free";
  color: string | null; private: boolean; sequence: number; last_modified: string | null;
  alarms: { offset_min?: number; at?: string }[];
  raw?: string;
};
export type IcsWarning = { uid?: string; code: string; message: string };
export type IcsParsed = { name: string | null; color: string | null; timezone: string | null; events: IcsEvent[]; warnings: IcsWarning[] };
export type IcsWriteIn = {
  name?: string | null; color?: string | null; timezone?: string | null; refresh_min?: number | null;
  now: string; events: Partial<IcsEvent>[]; object?: boolean;
};

export class CalCoreError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

let raw: Raw | undefined;

function load(): Raw {
  if (raw) return raw;
  const candidates = [
    process.env.CAL_CORE_JS,
    fileURLToPath(new URL("../../../remio-core/cal-core/pkg/node/cal_core.js", import.meta.url)), // repo: server/src/lib
    fileURLToPath(new URL("../../cal-core/node/cal_core.js", import.meta.url)), // image: /app/dist/lib
  ].filter((p): p is string => !!p);
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`cal-core WASM not found (run remio-core/cal-core/tools/build-wasm.sh), looked in ${candidates.join(", ")}`);
  const req = createRequire(import.meta.url);
  loaded = req.resolve(found);
  raw = req(found) as Raw;
  return raw;
}
let loaded: string | undefined;

function call<T>(fn: keyof Raw, input: unknown): T {
  let out: string;
  try {
    out = load()[fn](JSON.stringify(input));
  } catch (e) {
    // a trap (a panic in Rust) leaves the instance with whatever it had allocated: drop it, the next call loads a fresh one
    if (e instanceof WebAssembly.RuntimeError) {
      if (loaded) delete createRequire(import.meta.url).cache[loaded];
      raw = loaded = undefined;
      throw new CalCoreError("internal", "cal-core failed on this input");
    }
    throw e;
  }
  const r = JSON.parse(out) as { ok?: T; error?: { code: string; message: string } };
  if (r.error) throw new CalCoreError(r.error.code, r.error.message);
  return r.ok as T;
}

export const calCore = {
  /** Throws CalCoreError for a bad time, zone or rule. */
  validate: (s: SeriesIn) => call<null>("validate", s),
  bounds: (s: SeriesIn) => call<Bounds>("bounds", s),
  expand: (i: { series: SeriesIn; overrides?: unknown[]; from: string; to: string; viewer_tz: string; limit?: number }) =>
    call<{ occurrences: Occurrence[]; truncated: boolean }>("expand", i),
  describe: (i: { rule: string; start: string; start_tz?: string | null; lang: string }) => call<string>("describe", i),
  /** `.ics` text to events and import warnings; invalid_input when it is not iCalendar at all. */
  icsParse: (ics: string) => call<IcsParsed>("ics_parse", { ics }),
  icsWrite: (i: IcsWriteIn) => call<string>("ics_write", i),
  /** Public holidays of a region (D-093), at most 50 years at once. */
  holidays: (i: { region: string; from: number; to: number; lang: string }) => call<Holiday[]>("holidays", i),
  holidayRegions: (lang: string) => call<{ code: string; name: string }[]>("holiday_regions", { lang }),
};
