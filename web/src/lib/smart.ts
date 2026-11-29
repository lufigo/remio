import { addDays } from "./dates";
import type { RepeatRule } from "./recurrence";

export type Parsed = { title: string; fields: Record<string, unknown>; tags: string[] };

// \b does not know diacritics, so words are delimited by letter/digit lookarounds
const W = (src: string) => new RegExp(`(?<![\\p{L}\\d])(?:${src})(?![\\p{L}\\d])`, "iu");
const WD: [number, string][] = [
  [1, "pondělí|pondeli|monday|mon"], [2, "úterý|utery|tuesday|tue"], [3, "středa|středu|streda|stredu|wednesday|wed"],
  [4, "čtvrtek|ctvrtek|thursday|thu"], [5, "pátek|patek|friday|fri"], [6, "sobota|sobotu|saturday|sat"], [7, "neděle|nedeli|nedele|sunday|sun"],
];
const UNIT: Record<string, RepeatRule["freq"]> = {
  den: "day", dní: "day", dny: "day", dni: "day", day: "day", days: "day",
  týden: "week", týdny: "week", týdnů: "week", tyden: "week", week: "week", weeks: "week",
  měsíc: "month", měsíce: "month", měsíců: "month", mesic: "month", month: "month", months: "month",
  rok: "year", roky: "year", let: "year", roku: "year", year: "year", years: "year",
};
const UNITS = Object.keys(UNIT).join("|");
const FIXED: [string, RepeatRule["freq"]][] = [["denně|dennĕ|daily", "day"], ["týdně|tydne|weekly", "week"], ["měsíčně|mesicne|monthly", "month"], ["ročně|rocne|yearly|annually", "year"]];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Smart entry (D-038): picks date, time, repeat, #tags and !priority out of a typed line, in Czech and English.
 * Anything it does not recognise stays in the title. `today` is a local YYYY-MM-DD (floating time, D-009).
 */
export function parseSmart(input: string, today: string): Parsed {
  let s = ` ${input} `;
  const fields: Record<string, unknown> = {};
  const tags: string[] = [];
  let m: RegExpExecArray | null;
  // text that looked like a date or time but is not (31.2., "v 99") goes back where it was
  const kept: string[] = [];
  const take = (src: string, re: RegExp, ok: (m: RegExpExecArray) => boolean = () => true): [RegExpExecArray | null, string] => {
    const r = re.exec(src);
    if (!r) return [null, src];
    const good = ok(r);
    const mid = good ? " " : ` \u0000${kept.push(r[0]) - 1}\u0000 `;
    return [good ? r : null, `${src.slice(0, r.index)}${mid}${src.slice(r.index + r[0].length)}`];
  };

  // tags and priority
  s = s.replace(/(?<=\s)#([\p{L}\d_-]{1,60})(?=\s)/gu, (_, n: string) => { if (!tags.some((t) => t.toLowerCase() === n.toLowerCase())) tags.push(n); return " "; });
  [m, s] = take(s, /(?<=\s)(!{1,3})(?=\s)/);
  if (m) fields.priority = m[1]!.length;

  // repeat
  let freq: RepeatRule["freq"] | null = null, interval = 1;
  [m, s] = take(s, W(`(?:každ[ýéá]|every)\\s+(\\d{1,3})\\s*(${UNITS})`));
  if (m) { freq = UNIT[m[2]!.toLowerCase()]!; interval = Number(m[1]); }
  if (!freq) {
    [m, s] = take(s, W(`(?:každ[ýéá]|every)\\s+(${UNITS})`));
    if (m) freq = UNIT[m[1]!.toLowerCase()]!;
  }
  if (!freq) for (const [src, f] of FIXED) { [m, s] = take(s, W(src)); if (m) { freq = f; break; } }

  // time: "v 12", "ve 12:30", "at 5pm", "12:30"
  let time: string | null = null;
  const okTime = (r: RegExpExecArray) => Number(r[1]) <= 23 && Number(r[2] ?? 0) <= 59;
  [m, s] = take(s, W("(?:v|ve|at|@)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?"), okTime);
  if (!m) [m, s] = take(s, /(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/, okTime);
  if (m) {
    let h = Number(m[1]); const ap = m[3]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12; else if (ap === "am" && h === 12) h = 0;
    time = `${String(h).padStart(2, "0")}:${String(Number(m[2] ?? 0)).padStart(2, "0")}`;
  }

  // date
  let date: string | null = null;
  [m, s] = take(s, W("pozítří|pozitri|day after tomorrow"));
  if (m) date = addDays(today, 2);
  if (!date) { [m, s] = take(s, W("zítra|zitra|tomorrow")); if (m) date = addDays(today, 1); }
  if (!date) { [m, s] = take(s, W("dnes|dneska|today")); if (m) date = today; }
  if (!date) {
    [m, s] = take(s, W(`za\\s+(\\d{1,3})\\s*(dní|dny|dni|den|týdny|týdnů|týden|tyden|in\\s+\\d+)|in\\s+(\\d{1,3})\\s*(days?|weeks?)`));
    if (m) {
      const n = Number(m[1] ?? m[3]); const u = (m[2] ?? m[4] ?? "").toLowerCase();
      date = addDays(today, /^(týd|tyd|week)/.test(u) ? n * 7 : n);
    }
  }
  if (!date) {
    [m, s] = take(s, /(?<![\d.])(\d{4})-(\d{2})-(\d{2})(?![\d])/, (r) => !Number.isNaN(Date.parse(r[0])));
    if (m) date = m[0];
  }
  if (!date) {
    const real = (r: RegExpExecArray) => new Date(Number(r[3] ?? today.slice(0, 4)), Number(r[2]) - 1, Number(r[1])).getMonth() === Number(r[2]) - 1;
    [m, s] = take(s, /(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}))?(?![\d])/, real);
    if (m) {
      let y = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
      if (!m[3] && iso(new Date(y, Number(m[2]) - 1, Number(m[1]))) < today) y += 1;
      date = iso(new Date(y, Number(m[2]) - 1, Number(m[1])));
    }
  }
  if (!date) {
    for (const [n, src] of WD) {
      [m, s] = take(s, W(`(?:v|ve|o|on|next)\\s+(?:${src})|(?:${src})`));
      if (m) {
        const [y, mo, d] = today.split("-").map(Number) as [number, number, number];
        const cur = (new Date(y, mo - 1, d).getDay() + 6) % 7 + 1; // ISO weekday of today
        date = addDays(today, ((n - cur + 6) % 7) + 1); // strictly after today
        break;
      }
    }
  }

  if (freq || time) date ??= today; // a reminder time or a repeat needs a date
  if (date) fields.remind_date = date;
  if (time) fields.remind_time = time;
  if (freq) {
    const rule: RepeatRule = { freq, interval, mode: "schedule", end: { type: "never" } };
    if (freq === "month") rule.monthday = Number(date!.slice(8, 10));
    fields.repeat_rule = rule;
  }

  const title = s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)]!).replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").trim();
  return { title: title || input.trim(), fields, tags };
}
