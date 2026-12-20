import { expand } from "./calcore";
import { isDeleted, type Rec } from "./merge";
import { isAllDay, shiftWall, untilValue, wallDiff, type EventT, type Occ } from "./calendar";
import { uuid7 } from "./uuid";

/**
 * Edits of recurring events (D-101, D-103): "this one" makes an override with only the changed fields, "this and
 * following" splits the series on the client, "all" changes the master and moves the overrides by the same delta.
 * Every function returns plain changes; the store stamps them and pushes them in one batch, in order.
 */
export type CalChange = { entity: "event" | "event_alarm"; id: string; calendarId: string; fields: Record<string, unknown>; deleted?: boolean };
export type Scope = "this" | "following" | "all";
export type Patch = Record<string, unknown>; // event fields: start, end, title, …

const s = (r: Rec, n: string) => (typeof r.fields[n]?.v === "string" ? (r.fields[n]!.v as string) : null);
const same = (a: string, b: string) => wallDiff(a, b) === 0;
const after = (a: string, b: string) => wallDiff(b, a) >= 0; // a at or after b
const TIME = ["start", "start_tz", "end", "end_tz"];
const newId = () => uuid7();

/** Live overrides of a master. */
export const overridesOf = (recs: Record<string, Rec>, masterId: string) =>
  Object.values(recs).filter((r) => r.entity === "event" && !isDeleted(r) && s(r, "series_id") === masterId);

/** The fields of an override that change only what differs from the master. */
function overrideFields(m: EventT, o: Occ, patch: Patch): Patch {
  return {
    uid: m.uid, series_id: m.id, recurrence_id: o.recurrenceId, start: o.start, start_tz: o.startTz, end: o.end, end_tz: o.endTz,
    ...patch,
  };
}

export function editOccurrence(recs: Record<string, Rec>, o: Occ, scope: Scope, patch: Patch): CalChange[] {
  const m = o.master, cal = m.calendarId;
  if (!o.recurring) return [{ entity: "event", id: o.ev.id, calendarId: cal, fields: patch }];
  if (scope === "this") {
    if (o.ev.id !== m.id) return [{ entity: "event", id: o.ev.id, calendarId: cal, fields: patch }]; // already an override
    return [{ entity: "event", id: newId(), calendarId: cal, fields: overrideFields(m, o, patch) }];
  }
  if (scope === "following" && !same(o.recurrenceId!, m.start)) return split(recs, o, patch);
  return editAll(recs, o, patch);
}

/** Moves the master by the change of this occurrence, and every override with it, so they still line up (D-101). */
function editAll(recs: Record<string, Rec>, o: Occ, patch: Patch): CalChange[] {
  const m = o.master, cal = m.calendarId;
  const dStart = typeof patch.start === "string" ? wallDiff(o.start, patch.start) : 0;
  const dEnd = typeof patch.end === "string" ? wallDiff(o.end, patch.end) : 0;
  const rest = Object.fromEntries(Object.entries(patch).filter(([k]) => !TIME.includes(k)));
  const allDayNow = typeof patch.start === "string" && isAllDay(patch.start) !== isAllDay(m.start);
  const fields: Patch = { ...rest };
  if (allDayNow) Object.assign(fields, { start: patch.start, end: patch.end, start_tz: patch.start_tz ?? null, end_tz: patch.end_tz ?? null });
  else if (dStart || dEnd) {
    fields.start = shiftWall(m.start, dStart);
    fields.end = shiftWall(m.end, dEnd);
    if (dStart) { fields.exdates = m.exdates.map((x) => shiftWall(x, dStart)); fields.rdates = m.rdates.map((x) => shiftWall(x, dStart)); }
  }
  const out: CalChange[] = [{ entity: "event", id: m.id, calendarId: cal, fields }];
  if (!dStart && !allDayNow) return out;
  // recurrence_id is immutable: an override of a moved series is replaced by one at the new place
  for (const ov of overridesOf(recs, m.id)) {
    out.push({ entity: "event", id: ov.id, calendarId: cal, fields: {}, deleted: true });
    if (allDayNow) continue; // the old times no longer fit an all-day series
    const f: Patch = Object.fromEntries(Object.entries(ov.fields).map(([k, x]) => [k, x.v]));
    f.recurrence_id = shiftWall(s(ov, "recurrence_id")!, dStart);
    if (typeof f.start === "string") f.start = shiftWall(f.start, dStart);
    if (typeof f.end === "string") f.end = shiftWall(f.end, dEnd);
    out.push({ entity: "event", id: newId(), calendarId: cal, fields: f });
  }
  return out;
}

/** "This and following": the old series ends before this occurrence, a new one (new UID, split_from) carries on. */
function split(recs: Record<string, Rec>, o: Occ, patch: Patch): CalChange[] {
  const m = o.master, cal = m.calendarId, rid = o.recurrenceId!;
  const dStart = typeof patch.start === "string" ? wallDiff(o.start, patch.start) : 0;
  const dEnd = typeof patch.end === "string" ? wallDiff(o.end, patch.end) : 0;
  const { oldRule, newRule } = splitRule(m, rid);
  const nid = newId();
  const keep = (xs: string[]) => xs.filter((x) => !after(x, rid));
  const move = (xs: string[]) => xs.filter((x) => after(x, rid)).map((x) => shiftWall(x, dStart));
  const masterFields = Object.fromEntries(Object.entries(recs[m.id]?.fields ?? {}).map(([k, x]) => [k, x.v]));
  delete masterFields.raw_ical; // write-only, never pulled anyway
  const rest = Object.fromEntries(Object.entries(patch).filter(([k]) => !TIME.includes(k)));
  const len = wallDiff(m.start, m.end);
  const out: CalChange[] = [
    { entity: "event", id: m.id, calendarId: cal, fields: { rrule: oldRule, exdates: keep(m.exdates), rdates: keep(m.rdates) } },
    {
      entity: "event", id: nid, calendarId: cal, fields: {
        ...masterFields, ...rest, uid: `${crypto.randomUUID()}@remio`, split_from: m.id, rrule: newRule,
        start: shiftWall(rid.slice(0, isAllDay(rid) ? 10 : 16), dStart), end: shiftWall(shiftWall(rid.slice(0, isAllDay(rid) ? 10 : 16), len), dEnd),
        exdates: move(m.exdates), rdates: move(m.rdates),
      },
    },
  ];
  for (const ov of overridesOf(recs, m.id)) {
    const r = s(ov, "recurrence_id")!;
    if (!after(r, rid)) continue;
    out.push({ entity: "event", id: ov.id, calendarId: cal, fields: {}, deleted: true });
    const f: Patch = Object.fromEntries(Object.entries(ov.fields).map(([k, x]) => [k, x.v]));
    Object.assign(f, { series_id: nid, uid: out[1]!.fields.uid, recurrence_id: shiftWall(r, dStart) });
    if (same(r, rid)) Object.assign(f, rest); // the occurrence being edited
    if (typeof f.start === "string") f.start = shiftWall(f.start, dStart);
    if (typeof f.end === "string") f.end = shiftWall(f.end, dEnd);
    out.push({ entity: "event", id: newId(), calendarId: cal, fields: f });
  }
  return out;
}

/** UNTIL just before `rid` for the old series; COUNT is shared between the two by the occurrences already past. */
export function splitRule(m: EventT, rid: string): { oldRule: string | null; newRule: string | null } {
  if (!m.rrule) return { oldRule: null, newRule: null };
  const base = m.rrule.split(";").filter((x) => !/^(UNTIL|COUNT)=/.test(x));
  const count = /COUNT=(\d+)/.exec(m.rrule);
  const until = /UNTIL=[^;]+/.exec(m.rrule)?.[0];
  if (count) {
    const before = expand({
      series: { start: m.start, start_tz: m.startTz, end: m.end, end_tz: m.endTz, rrule: m.rrule, exdates: [] },
      from: "1900-01-01T00:00:00Z", to: "2200-01-01T00:00:00Z", viewer_tz: m.startTz ?? "UTC", limit: +count[1]!,
    }).occurrences.filter((x) => !after(x.recurrence_id, rid)).length;
    return { oldRule: [...base, `COUNT=${Math.max(1, before)}`].join(";"), newRule: [...base, `COUNT=${Math.max(1, +count[1]! - before)}`].join(";") };
  }
  const prev = isAllDay(rid) ? shiftWall(rid, -1440) : shiftWall(rid.slice(0, 16), -1);
  return {
    oldRule: [...base, `UNTIL=${untilValue(isAllDay(prev) ? prev : `${prev}:59`, m.start, m.startTz)}`].join(";"),
    newRule: until ? [...base, until].join(";") : base.join(";"),
  };
}

/** Deletes go to the trash (D-042); a single occurrence becomes an EXDATE of its series. */
export function deleteOccurrence(recs: Record<string, Rec>, o: Occ, scope: Scope): CalChange[] {
  const m = o.master, cal = m.calendarId;
  if (!o.recurring) return [{ entity: "event", id: o.ev.id, calendarId: cal, fields: {}, deleted: true }];
  const ovs = overridesOf(recs, m.id);
  if (scope === "this") {
    const out: CalChange[] = [{ entity: "event", id: m.id, calendarId: cal, fields: { exdates: [...m.exdates, o.recurrenceId!] } }];
    if (o.ev.id !== m.id) out.push({ entity: "event", id: o.ev.id, calendarId: cal, fields: {}, deleted: true });
    return out;
  }
  if (scope === "following" && !same(o.recurrenceId!, m.start)) {
    const rid = o.recurrenceId!;
    return [
      { entity: "event", id: m.id, calendarId: cal, fields: { rrule: splitRule(m, rid).oldRule, exdates: m.exdates.filter((x) => !after(x, rid)), rdates: m.rdates.filter((x) => !after(x, rid)) } },
      ...ovs.filter((ov) => after(s(ov, "recurrence_id")!, rid)).map((ov): CalChange => ({ entity: "event", id: ov.id, calendarId: cal, fields: {}, deleted: true })),
    ];
  }
  return [m.id, ...ovs.map((x) => x.id)].map((id): CalChange => ({ entity: "event", id, calendarId: cal, fields: {}, deleted: true }));
}
