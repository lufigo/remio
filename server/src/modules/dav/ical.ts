/**
 * Just enough iCalendar (RFC 5545) for the VTODO objects of the CalDAV server (D-105): content lines with
 * parameters, components, TEXT escaping and folding. Events go through cal-core; tasks are only the server's.
 */
export type Prop = { name: string; params: Record<string, string>; value: string };
export type Comp = { name: string; props: Prop[]; comps: Comp[] };

export class IcalError extends Error {}

const MAX_DEPTH = 8;
const MAX_LINES = 20_000;

export function unfold(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) out[out.length - 1] += line.slice(1);
    else if (line.length) out.push(line);
  }
  return out;
}

/** One content line: NAME;PARAM=a,"b";X=y:value. Parameter names upper-cased, quotes removed. */
export function parseLine(line: string): Prop | null {
  let i = 0;
  while (i < line.length && line[i] !== ";" && line[i] !== ":") i++;
  const name = line.slice(0, i).toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(name)) return null;
  const params: Record<string, string> = {};
  while (line[i] === ";") {
    i++;
    const eq = line.indexOf("=", i);
    if (eq < 0) return null;
    const key = line.slice(i, eq).toUpperCase();
    i = eq + 1;
    const vals: string[] = [];
    for (;;) {
      if (line[i] === '"') {
        const end = line.indexOf('"', i + 1);
        if (end < 0) return null;
        vals.push(line.slice(i + 1, end));
        i = end + 1;
      } else {
        let j = i;
        while (j < line.length && line[j] !== "," && line[j] !== ";" && line[j] !== ":") j++;
        vals.push(line.slice(i, j));
        i = j;
      }
      if (line[i] === ",") { i++; continue; }
      break;
    }
    params[key] = vals.join(",");
  }
  if (line[i] !== ":") return null;
  return { name, params, value: line.slice(i + 1) };
}

/** The top component of a file (VCALENDAR) with everything inside it. */
export function parse(text: string): Comp {
  const lines = unfold(text);
  if (lines.length > MAX_LINES) throw new IcalError("too many lines");
  const root: Comp = { name: "#root", props: [], comps: [] };
  const stack: Comp[] = [root];
  for (const line of lines) {
    const p = parseLine(line);
    if (!p) continue; // a broken line is skipped, as cal-core does
    const top = stack[stack.length - 1]!;
    if (p.name === "BEGIN") {
      if (stack.length > MAX_DEPTH) throw new IcalError("nested too deep");
      const c: Comp = { name: p.value.trim().toUpperCase(), props: [], comps: [] };
      top.comps.push(c);
      stack.push(c);
    } else if (p.name === "END") {
      if (stack.length === 1 || top.name !== p.value.trim().toUpperCase()) throw new IcalError("unbalanced component");
      stack.pop();
    } else top.props.push(p);
  }
  if (stack.length !== 1) throw new IcalError("unterminated component");
  const cal = root.comps.find((c) => c.name === "VCALENDAR");
  if (!cal) throw new IcalError("no VCALENDAR");
  return cal;
}

export const prop = (c: Comp, name: string) => c.props.find((p) => p.name === name);
export const props = (c: Comp, name: string) => c.props.filter((p) => p.name === name);

export const unescapeText = (v: string) =>
  v.replace(/\\([\\;,nN])/g, (_, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));
export const escapeText = (v: string) =>
  v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n")
    // a lone CR ends a line for some parsers and would start a property of its own
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "");

/** Splits a TEXT list (CATEGORIES) on commas that are not escaped. */
export function textList(v: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < v.length; i++) {
    if (v[i] === "\\" && i + 1 < v.length) { cur += v[i]! + v[i + 1]!; i++; continue; }
    if (v[i] === ",") { out.push(unescapeText(cur)); cur = ""; continue; }
    cur += v[i];
  }
  out.push(unescapeText(cur));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Folds a line at 75 octets without splitting a UTF-8 character. */
export function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let start = 0, limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--; // not inside a character
    parts.push(bytes.subarray(start, end).toString("utf8"));
    start = end;
    limit = 74; // the leading space of a continuation counts
  }
  return parts.join("\r\n ");
}

export const write = (lines: string[]) => lines.map(fold).join("\r\n") + "\r\n";

/** A DATE or DATE-TIME value: date, local time (HH:MM), and whether it was UTC or had a zone. */
export type When = { date: string; time: string | null; utc: boolean; tz: string | null };

export function parseWhen(p: Prop | undefined): When | null {
  if (!p) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(p.value.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (Number.isNaN(Date.parse(date))) return null;
  if (!m[4]) return { date, time: null, utc: false, tz: null };
  if (+m[4] > 23 || +m[5]! > 59) return null;
  return { date, time: `${m[4]}:${m[5]}`, utc: !!m[7], tz: p.params.TZID ?? null };
}

/** An instant in UTC as an iCalendar DATE-TIME. */
export const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** A DURATION (TRIGGER) in minutes, negative before; null when it is not one. */
export function parseDuration(v: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m || v.trim() === "P" || /T$/.test(v.trim())) return null;
  const min = (+(m[2] ?? 0)) * 7 * 1440 + (+(m[3] ?? 0)) * 1440 + (+(m[4] ?? 0)) * 60 + (+(m[5] ?? 0)) + Math.floor(+(m[6] ?? 0) / 60);
  return m[1] === "-" ? -min : min;
}

export function formatDuration(min: number): string {
  const sign = min < 0 ? "-" : "";
  let m = Math.abs(min);
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  if (!d && !h && !m) return "PT0S";
  if (!h && !m) return `${sign}P${d}D`;
  return `${sign}P${d ? `${d}D` : ""}T${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
}
