/**
 * cal-core (D-098) in the browser: recurrence, time zones and iCal as WebAssembly, the same rules as the server and
 * the native clients. Loaded lazily, only when the calendar module opens (about 350 kB gzipped).
 * Built by remio-core/cal-core/tools/build-wasm.sh into remio-core/cal-core/pkg/web (outside git); vite.config.ts maps `@cal-core/web` to it.
 */
type Raw = Record<"expand" | "bounds" | "validate" | "describe" | "ics_parse" | "ics_write", (input: string) => string>;

export type SeriesIn = {
  start: string; start_tz?: string | null; end: string; end_tz?: string | null;
  rrule?: string | null; rdates?: string[]; exdates?: string[];
};
export type OverrideIn = { id: string; recurrence_id: string; start: string; start_tz?: string | null; end: string; end_tz?: string | null };
export type Occurrence = {
  recurrence_id: string; start: string; start_tz: string | null; end: string; end_tz: string | null;
  start_utc: string; end_utc: string; override_id: string | null;
};
export type IcsEvent = {
  uid: string; recurrence_id: string | null; title: string; location: string | null; notes: string;
  url: string | null; conference_url: string | null;
  start: string; start_tz: string | null; end: string; end_tz: string | null;
  rrule: string | null; rdates: string[]; exdates: string[];
  status: "confirmed" | "tentative" | "cancelled"; transparency: "busy" | "free";
  color: string | null; private: boolean; sequence?: number; last_modified?: string | null;
  alarms: { offset_min?: number; at?: string }[];
};

export class CalCoreError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

let raw: Raw | null = null;
let loading: Promise<void> | null = null;

/** Loads the WASM once; later calls resolve at once. */
export function loadCalCore(): Promise<void> {
  return (loading ??= import("@cal-core/web").then(async (m) => {
    await m.default();
    raw = m as unknown as Raw;
  }).catch((e) => { loading = null; throw e; }));
}
/** For tests: the Node build of the same module. */
export function setCalCore(r: Raw) { raw = r; loading = Promise.resolve(); }
export const calCoreReady = () => raw !== null;

function call<T>(fn: keyof Raw, input: unknown): T {
  if (!raw) throw new Error("cal-core not loaded");
  const out = JSON.parse(raw[fn](JSON.stringify(input))) as { ok?: T; error?: { code: string; message: string } };
  if (out.error) throw new CalCoreError(out.error.code, out.error.message);
  return out.ok as T;
}

export const expand = (i: { series: SeriesIn; overrides?: OverrideIn[]; from: string; to: string; viewer_tz: string; limit?: number }) =>
  call<{ occurrences: Occurrence[]; truncated: boolean }>("expand", i);
export const validate = (s: SeriesIn) => call<unknown>("validate", s);
export const describeRule = (rule: string, start: string, startTz: string | null, lang: string) =>
  call<string>("describe", { rule, start, start_tz: startTz, lang });
export const icsParse = (ics: string) =>
  call<{ name: string | null; color: string | null; timezone: string | null; events: IcsEvent[]; warnings: { uid?: string; code: string; message: string }[] }>("ics_parse", { ics });
export const icsWrite = (i: { name?: string | null; color?: string | null; timezone?: string | null; now: string; events: Partial<IcsEvent>[] }) =>
  call<string>("ics_write", i);
