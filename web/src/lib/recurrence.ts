import { addDays } from "./dates";

/**
 * repeat_rule, see DATA-MODEL.md. `weekdays` are ISO numbers (1 = Monday .. 7 = Sunday).
 * `end.count` is the number of occurrences still to come INCLUDING the current one: completing the last one (count 1) finishes the task.
 */
export type RepeatRule = {
  freq: "day" | "week" | "month" | "year"; interval: number; weekdays?: number[]; monthday?: number;
  mode: "schedule" | "completion";
  end: { type: "never" } | { type: "date"; date: string } | { type: "count"; count: number };
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Reads a rule written by any client; anything unusable gives null (the task then counts as "recurring, unsupported"). */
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

const dayNo = (s: string) => Math.floor(Date.parse(`${s}T00:00:00Z`) / 86_400_000);
const isoDow = (n: number) => ((n + 3) % 7) + 1; // day 0 (1970-01-01) was a Thursday
const weekNo = (n: number) => Math.floor((n + 3) / 7); // weeks start on Monday
const dim = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const fmt = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** First occurrence strictly after `from`. Month ends clamp (31st -> 28th/30th) without drifting, because the day comes from the rule. */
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

/**
 * What completing an occurrence does. `due` is the task's current date (null: treat today as the occurrence).
 * "schedule" keeps the rhythm and skips occurrences that are already in the past, "completion" counts from today.
 * Returns null when the series is over, then the task is completed for real.
 */
export function advance(rule: RepeatRule, due: string | null, today: string): { date: string; rule: RepeatRule } | null {
  let next = step(rule, rule.mode === "completion" ? today : (due ?? today));
  if (rule.mode === "schedule") for (let i = 0; next <= today && i < 1000; i++) next = step(rule, next);
  if (rule.end.type === "date" && next > rule.end.date) return null;
  if (rule.end.type === "count") {
    if (rule.end.count <= 1) return null;
    return { date: next, rule: { ...rule, end: { type: "count", count: rule.end.count - 1 } } };
  }
  return { date: next, rule };
}
