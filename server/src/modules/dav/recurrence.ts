/**
 * The repeat rule of a task (DATA-MODEL.md), as the web client reads and advances it (web/src/lib/recurrence.ts,
 * the reference for every client), and its translation to and from an RRULE for VTODO (D-105).
 */
export type RepeatRule = {
  freq: "day" | "week" | "month" | "year"; interval: number; weekdays?: number[]; monthday?: number;
  mode: "schedule" | "completion";
  end: { type: "never" } | { type: "date"; date: string } | { type: "count"; count: number };
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

export function parseRule(v: unknown): RepeatRule | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (r.freq !== "day" && r.freq !== "week" && r.freq !== "month" && r.freq !== "year") return null;
  const interval = r.interval === undefined ? 1 : int(r.interval, 1, 999);
  if (interval === null) return null;
  const out: RepeatRule = { freq: r.freq, interval, mode: r.mode === "completion" ? "completion" : "schedule", end: { type: "never" } };
  if (Array.isArray(r.weekdays)) {
    const w = [...new Set(r.weekdays.map((x) => int(x, 1, 7)))];
    if (w.includes(null)) return null;
    if (w.length) out.weekdays = (w as number[]).sort();
  }
  if (r.monthday !== undefined) { const m = int(r.monthday, 1, 31); if (m === null) return null; out.monthday = m; }
  const e = r.end as Record<string, unknown> | undefined;
  if (e?.type === "date") { if (typeof e.date !== "string" || !DATE.test(e.date)) return null; out.end = { type: "date", date: e.date }; }
  else if (e?.type === "count") { const c = int(e.count, 1, 9999); if (c === null) return null; out.end = { type: "count", count: c }; }
  return out;
}

const addDays = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayNo = (s: string) => Math.floor(Date.parse(`${s}T00:00:00Z`) / 86_400_000);
const isoDow = (n: number) => ((n + 3) % 7) + 1; // day 0 (1970-01-01) was a Thursday
const weekNo = (n: number) => Math.floor((n + 3) / 7); // weeks start on Monday
const dim = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const fmt = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** First occurrence strictly after `from`. */
export function step(rule: RepeatRule, from: string): string {
  const [y, m, d] = from.split("-").map(Number) as [number, number, number];
  if (rule.freq === "day") return addDays(from, rule.interval);
  if (rule.freq === "week") {
    if (!rule.weekdays?.length) return addDays(from, 7 * rule.interval);
    const base = dayNo(from);
    for (let i = 1; i <= 7 * rule.interval + 7; i++) {
      const n = base + i;
      if (rule.weekdays.includes(isoDow(n)) && (weekNo(n) - weekNo(base)) % rule.interval === 0) return addDays(from, i);
    }
  }
  if (rule.freq === "month") {
    const t = y * 12 + (m - 1) + rule.interval, ny = Math.floor(t / 12), nm = (t % 12) + 1;
    return fmt(ny, nm, Math.min(rule.monthday ?? d, dim(ny, nm)));
  }
  const ny = y + rule.interval;
  return fmt(ny, m, Math.min(d, dim(ny, m)));
}

/** What completing an occurrence does; null when the series is over and the task is completed for real. */
export function advance(rule: RepeatRule, due: string | null, today: string): { date: string; rule: RepeatRule } | null {
  let next = step(rule, rule.mode === "completion" ? today : (due ?? today));
  if (rule.mode === "schedule") for (let i = 0; next <= today && i < 1000; i++) next = step(rule, next);
  if (rule.end.type === "date" && next > rule.end.date) return null;
  if (rule.end?.type === "count") {
    if (rule.end.count <= 1) return null;
    return { date: next, rule: { ...rule, end: { type: "count", count: rule.end.count - 1 } } };
  }
  return { date: next, rule };
}

const FREQ = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" } as const;
const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/**
 * The rule as an RRULE. DTSTART of the VTODO is the current date, so COUNT (occurrences still to come including
 * the current one) means the same in both.
 */
export function toRrule(rule: RepeatRule): string {
  const parts = [`FREQ=${FREQ[rule.freq]}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === "week" && rule.weekdays?.length) parts.push(`BYDAY=${rule.weekdays.map((d) => DAYS[d - 1]).join(",")}`);
  if (rule.freq === "month" && rule.monthday) parts.push(`BYMONTHDAY=${rule.monthday}`);
  if (rule.end?.type === "count") parts.push(`COUNT=${rule.end.count}`);
  if (rule.end?.type === "date") parts.push(`UNTIL=${rule.end.date.replace(/-/g, "")}`);
  return parts.join(";");
}

/** An RRULE remio can keep, or null when it cannot (hourly, BYSETPOS, "the second Tuesday" and the like). */
export function fromRrule(v: string, mode: RepeatRule["mode"] = "schedule"): RepeatRule | null {
  const kv = new Map<string, string>();
  for (const part of v.trim().split(";")) {
    const [k, val] = part.split("=");
    if (!k || val === undefined) return null;
    kv.set(k.toUpperCase(), val.toUpperCase());
  }
  const FREQS: Record<string, RepeatRule["freq"]> = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" };
  const freq = FREQS[kv.get("FREQ") ?? ""];
  if (!freq) return null;
  const known = new Set(["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "COUNT", "UNTIL", "WKST"]);
  if ([...kv.keys()].some((k) => !known.has(k))) return null;
  const interval = kv.has("INTERVAL") ? Number(kv.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 999) return null;
  const rule: RepeatRule = { freq, interval, mode, end: { type: "never" } };
  if (kv.has("BYDAY")) {
    if (freq !== "week") return null;
    const days = kv.get("BYDAY")!.split(",").map((d) => DAYS.indexOf(d) + 1);
    if (days.some((d) => d < 1)) return null; // an ordinal (1MO) or an unknown day
    rule.weekdays = [...new Set(days)].sort();
  }
  if (kv.has("BYMONTHDAY")) {
    const d = Number(kv.get("BYMONTHDAY"));
    if (freq !== "month" || !Number.isInteger(d) || d < 1 || d > 31) return null;
    rule.monthday = d;
  }
  if (kv.has("COUNT")) {
    const c = Number(kv.get("COUNT"));
    if (!Number.isInteger(c) || c < 1 || c > 9999) return null;
    rule.end = { type: "count", count: c };
  } else if (kv.has("UNTIL")) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(kv.get("UNTIL")!);
    if (!m) return null;
    rule.end = { type: "date", date: `${m[1]}-${m[2]}-${m[3]}` };
  }
  return rule;
}
