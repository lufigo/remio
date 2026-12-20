import { i18n } from "./i18n.svelte";
import { localMs } from "./calendar";

/**
 * Dates and times for the calendar (D-101): the words follow the UI language, the 12 or 24 hour clock follows the
 * browser's region when it speaks the same language.
 */
export function locale() {
  const nav = typeof navigator !== "undefined" ? navigator.language : "en-GB";
  if (i18n.lang === "cs") return "cs-CZ";
  return nav.toLowerCase().startsWith("en") ? nav : "en-GB";
}
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), o);
const day = (d: string) => new Date(localMs(d));

export const fmtTime = (ms: number) => f({ hour: "numeric", minute: "2-digit" }).format(ms);
export const fmtHour = (h: number) => f({ hour: "numeric" }).format(new Date(2000, 0, 1, h));
export const fmtMonthYear = (d: string) => cap(f({ month: "long", year: "numeric" }).format(day(d)));
export const fmtMonth = (d: string) => cap(f({ month: "long" }).format(day(d)));
export const fmtWeekdayShort = (d: string) => cap(f({ weekday: "short" }).format(day(d)).replace(/\.$/, ""));
export const fmtWeekdayNarrow = (d: string) => cap(f({ weekday: "narrow" }).format(day(d)));
export const fmtDayLong = (d: string) => cap(f({ weekday: "long", day: "numeric", month: "long" }).format(day(d)));
/** A day inside a sentence, without the weekday ("17. prosince", already in the genitive Czech sentences need). */
export const fmtDayInline = (d: string) => f({ day: "numeric", month: "long" }).format(day(d));
export const fmtDayMonth = (d: string) => f({ day: "numeric", month: "numeric" }).format(day(d));
export const fmtFull = (d: string) => cap(f({ weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(day(d)));
export const fmtRange = (a: number, b: number) => `${fmtTime(a)}–${fmtTime(b)}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
