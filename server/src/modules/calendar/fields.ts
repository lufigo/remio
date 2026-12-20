import type { IcsEvent } from "../../lib/cal-core.js";

/**
 * The event fields an .ics file carries, as sync field name → column. Import compares and writes these; export
 * reads them, taking an override's unset fields from its master (D-101).
 */
export const ICS_FIELDS = {
  title: "title", location: "location", notes: "notes", url: "url", conference_url: "conferenceUrl",
  start: "start", start_tz: "startTz", end: "end", end_tz: "endTz",
  rrule: "rrule", rdates: "rdates", exdates: "exdates", status: "status", transparency: "transparency", private: "private",
} as const satisfies Partial<Record<keyof IcsEvent, string>>;
export type IcsField = keyof typeof ICS_FIELDS;
export const ICS_FIELD_NAMES = Object.keys(ICS_FIELDS) as IcsField[];

/** Column values of a parsed event, in the shape the events table stores them. */
export function columnsOf(e: IcsEvent): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of ICS_FIELD_NAMES) out[ICS_FIELDS[name]] = (e as any)[name] ?? (name === "rdates" || name === "exdates" ? [] : null);
  out.notes ??= "";
  out.title ??= "";
  return out;
}

const norm = (v: unknown) => JSON.stringify(v ?? null);
/** Sync field names whose values differ between a stored event and a parsed one. */
export function changedFields(row: Record<string, any>, cols: Record<string, unknown>): IcsField[] {
  return ICS_FIELD_NAMES.filter((n) => norm(row[ICS_FIELDS[n]]) !== norm(cols[ICS_FIELDS[n]]));
}

/**
 * The fields a downloaded event sets for itself. An occurrence that is not marked private follows its series, so the
 * owner who later makes the series private hides its moved occurrences as well (D-101).
 */
export const ownFields = (ev: { recurrence_id?: string | null; private?: boolean | null }): IcsField[] =>
  ev.recurrence_id && !ev.private ? ICS_FIELD_NAMES.filter((n) => n !== "private") : [...ICS_FIELD_NAMES];
