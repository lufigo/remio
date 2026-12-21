import type { Rec } from "./merge";
import { isDeleted } from "./merge";
import { expand, type Occurrence } from "./calcore";
import type { ListT, Task } from "./model";

/** The calendar module (D-089 to D-103): records to view models, time arithmetic, layout. No Svelte state here, so it tests in Node. */
export type Role = "owner" | "write" | "read" | "busy";
export type Alarms = { timed: number[]; all_day: number[] };
export type CalendarT = {
  id: string; name: string; color: string; icon: string | null; position: string; kind: string;
  role: Role; hidden: boolean; notifyChanges: boolean; defaultAlarms: Alarms; memberId: string | null; shared: boolean;
  /** Events come from outside only: a subscribed address or the holiday generator (D-093, D-104). */
  readOnly: boolean; syncedAt: string | null; syncError: string | null; refreshMin: number | null;
};
/** My invitation to someone's event (D-091): the row lives in the organizer's calendar. */
export type Invite = { id: string; eventId: string; calendarId: string; response: Response; displayCalendarId: string | null };
export type Response = "needs_action" | "accepted" | "tentative" | "declined";
/** Where an invited event shows: the attendee's chosen calendar (colour, hiding) and the invitation itself. */
export type InvitedAt = { cal: CalendarT; invite: Invite };
export type EventT = {
  id: string; calendarId: string; uid: string; seriesId: string | null; recurrenceId: string | null; splitFrom: string | null;
  title: string; location: string | null; notes: string; url: string | null; conferenceUrl: string | null;
  start: string; startTz: string | null; end: string; endTz: string | null;
  rrule: string | null; rdates: string[]; exdates: string[];
  status: "confirmed" | "tentative" | "cancelled"; transparency: "busy" | "free"; color: string | null; private: boolean;
  travelMin: number | null; busy: boolean; attendeesEdit: boolean;
  /** Who made the event; an override counts as its series' (D-101). */
  createdBy: string | null;
};
/** One occurrence on screen: times as instants in ms, all-day ones as local dates. */
export type Occ = {
  key: string; ev: EventT; master: EventT; recurrenceId: string | null; recurring: boolean;
  start: string; startTz: string | null; end: string; endTz: string | null;
  allDay: boolean; startMs: number; endMs: number; cal: CalendarT;
  /** Set when I am invited to this event. */
  invite: Invite | null;
};

export const DEFAULT_ALARMS: Alarms = { timed: [-15], all_day: [-900] };
export const CAL_COLORS = ["#0071e3", "#1b8a3d", "#c46f00", "#8e3fc8", "#0e7c86", "#c0204a", "#5e5ce6", "#6b7785"];

const v = (r: Rec, n: string) => r.fields[n]?.v;
/** A colour from someone else's calendar or an .ics goes into CSS: only #hex or a colour name, never `url(…)`. */
const colorOf = (c: string | null) => (c && /^(#[0-9a-f]{3,8}|[a-z]{1,30})$/i.test(c) ? c : null);
/** Colours stored by name (the default calendar is "blue") shown in the palette, readable in both themes. */
const NAMED: Record<string, string> = {
  blue: CAL_COLORS[0]!, green: CAL_COLORS[1]!, orange: CAL_COLORS[2]!, purple: CAL_COLORS[3]!,
  teal: CAL_COLORS[4]!, red: CAL_COLORS[5]!, indigo: CAL_COLORS[6]!, gray: CAL_COLORS[7]!, grey: CAL_COLORS[7]!,
};
const named = (c: string | null) => (c ? NAMED[c.toLowerCase()] ?? c : null);
const str = (r: Rec, n: string) => (typeof v(r, n) === "string" ? (v(r, n) as string) : null);
const arr = (r: Rec, n: string) => (Array.isArray(v(r, n)) ? (v(r, n) as string[]) : []);

export function toCalendar(r: Rec, mine: Rec | undefined, members: number): CalendarT {
  const da = mine && v(mine, "default_alarms");
  return {
    id: r.id, name: str(r, "name") ?? "", icon: str(r, "icon"), position: str(r, "position") ?? "", kind: str(r, "kind") ?? "local",
    color: named(colorOf((mine && str(mine, "color")) || str(r, "color"))) || CAL_COLORS[0]!,
    role: ((mine && str(mine, "role")) ?? "read") as Role, hidden: !!mine && v(mine, "hidden") === true,
    notifyChanges: !!mine && v(mine, "notify_changes") === true,
    defaultAlarms: da && typeof da === "object" ? (da as Alarms) : DEFAULT_ALARMS, memberId: mine?.id ?? null, shared: members > 1,
    readOnly: ["subscription", "holidays"].includes(str(r, "kind") ?? "local"),
    syncedAt: str(r, "synced_at"), syncError: str(r, "sync_error"), refreshMin: typeof v(r, "refresh_min") === "number" ? (v(r, "refresh_min") as number) : null,
  };
}

/** An override has only the fields it changed (D-101): the rest comes from its master. */
const SERIES_ONLY = new Set(["uid", "series_id", "recurrence_id", "split_from", "rrule", "rdates", "exdates"]);
export function toEvent(r: Rec, master?: Rec): EventT {
  const f = master ? { ...Object.fromEntries(Object.entries(master.fields).filter(([k]) => !SERIES_ONLY.has(k))), ...r.fields } : r.fields;
  const m: Rec = { ...r, fields: f };
  const status = str(m, "status");
  return {
    id: r.id, calendarId: r.list_id, uid: str(m, "uid") ?? "", seriesId: str(m, "series_id"), recurrenceId: str(m, "recurrence_id"),
    splitFrom: str(m, "split_from"), title: str(m, "title") ?? "", location: str(m, "location"), notes: str(m, "notes") ?? "",
    url: str(m, "url"), conferenceUrl: str(m, "conference_url"),
    start: str(m, "start") ?? "", startTz: str(m, "start_tz"), end: str(m, "end") ?? "", endTz: str(m, "end_tz"),
    rrule: str(m, "rrule"), rdates: arr(m, "rdates"), exdates: arr(m, "exdates"),
    status: status === "tentative" || status === "cancelled" ? status : "confirmed",
    transparency: str(m, "transparency") === "free" ? "free" : "busy", color: colorOf(str(m, "color")), private: v(m, "private") === true,
    travelMin: typeof v(m, "travel_min") === "number" ? (v(m, "travel_min") as number) : null, busy: !!r.busy || !!master?.busy,
    attendeesEdit: v(master ?? r, "attendees_can_edit") === true, createdBy: str(master ?? r, "created_by"),
  };
}

export const isAllDay = (s: string) => s.length === 10;
export const viewerTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

// ---- wall-clock arithmetic on wire values ("YYYY-MM-DD" or "YYYY-MM-DDTHH:MM[:SS]"), zone-free ----
const pad = (n: number) => String(n).padStart(2, "0");
const naive = (w: string) => Date.UTC(+w.slice(0, 4), +w.slice(5, 7) - 1, +w.slice(8, 10), +(w.slice(11, 13) || 0), +(w.slice(14, 16) || 0), +(w.slice(17, 19) || 0));
const fromNaive = (ms: number, dateOnly: boolean) => {
  const d = new Date(ms);
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return dateOnly ? day : `${day}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
/** Minutes between two wall times (b - a). */
export const wallDiff = (a: string, b: string) => Math.round((naive(b) - naive(a)) / 60000);
export const shiftWall = (w: string, minutes: number) => fromNaive(naive(w) + minutes * 60000, isAllDay(w));
export const addDays = (d: string, n: number) => fromNaive(naive(d) + n * 86400000, true);
export const daysBetween = (a: string, b: string) => Math.round((naive(b) - naive(a)) / 86400000);
/** ISO weekday 1 (Monday) to 7. */
export const weekday = (d: string) => ((new Date(naive(d)).getUTCDay() + 6) % 7) + 1;

/** Local date of an instant in the browser's zone. */
export const localDate = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Instant of a local wall time in the browser's zone. */
export const localMs = (w: string) => new Date(+w.slice(0, 4), +w.slice(5, 7) - 1, +w.slice(8, 10), +(w.slice(11, 13) || 0), +(w.slice(14, 16) || 0)).getTime();
/** Wall time of an instant in a zone (null: the browser's, for floating times). */
export function wallIn(ms: number, tz: string | null): string {
  if (!tz) { const d = new Date(ms); return `${localDate(ms)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** First day of the week from the region (D-101): 1 Monday … 7 Sunday. */
export function firstDay(locale: string): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
    return l.getWeekInfo?.().firstDay ?? l.weekInfo?.firstDay ?? 1;
  } catch { return 1; }
}
export const weekStart = (d: string, first: number) => addDays(d, -((weekday(d) - first + 7) % 7));
/** ISO 8601 week number. */
export function isoWeek(d: string) {
  const thu = addDays(d, 4 - weekday(d));
  return Math.floor(daysBetween(`${thu.slice(0, 4)}-01-01`, thu) / 7) + 1;
}

// ---- occurrences ----
type Cache = Map<string, { sig: string; occ: Occurrence[] }>;
const cache: Cache = new Map();
const sigOf = (...rs: (Rec | undefined)[]) => rs.map((r) => (r ? `${r.id}:${Object.values(r.fields).map((f) => f.hlc).join(",")}:${r.deleted}:${r.restored}` : "")).join("|");

/**
 * Every visible occurrence between two instants. Masters expand in cal-core with their live overrides; an override
 * whose master is gone shows on its own. Cancelled occurrences and calendars hidden by the member are left out.
 */
export function occurrences(recs: Record<string, Rec>, cals: Map<string, CalendarT>, fromMs: number, toMs: number, tz = viewerTz(), invited?: Map<string, InvitedAt>): Occ[] {
  const inv = (r: Rec) => invited?.get(str(r, "series_id") ?? r.id);
  const live = Object.values(recs).filter((r) => !isDeleted(r) && (cals.has(r.list_id) || !!inv(r)));
  const overrides = new Map<string, Rec[]>();
  for (const r of live) { const s = str(r, "series_id"); if (s) overrides.set(s, [...(overrides.get(s) ?? []), r]); }
  const from = new Date(fromMs).toISOString(), to = new Date(toMs).toISOString();
  const out: Occ[] = [];
  for (const r of live) {
    const sid = str(r, "series_id");
    const master = sid ? recs[sid] : undefined;
    if (sid && master) continue; // expanded with its master, or in the trash with it
    const ovs = sid ? [] : (overrides.get(r.id) ?? []);
    const at = inv(r);
    const cal = cals.get(r.list_id) ?? at!.cal;
    if (cal.hidden) continue;
    const key = `${r.id}@${from}@${to}@${tz}`, sig = sigOf(r, ...ovs);
    let occ = cache.get(key)?.sig === sig ? cache.get(key)!.occ : null;
    if (!occ) {
      const m = toEvent(r);
      try {
        occ = expand({
          series: { start: m.start, start_tz: m.startTz, end: m.end, end_tz: m.endTz, rrule: sid ? null : m.rrule, rdates: sid ? [] : m.rdates, exdates: sid ? [] : m.exdates },
          overrides: ovs.map((o) => ({ id: o.id, recurrence_id: str(o, "recurrence_id") ?? "", start: str(o, "start") ?? m.start, start_tz: o.fields.start_tz ? str(o, "start_tz") : m.startTz, end: str(o, "end") ?? m.end, end_tz: o.fields.end_tz ? str(o, "end_tz") : m.endTz })),
          from, to, viewer_tz: tz, limit: 2000,
        }).occurrences;
      } catch { occ = []; } // a record cal-core cannot read stays out of the view instead of breaking it
      cache.set(key, { sig, occ });
      if (cache.size > 5000) cache.delete(cache.keys().next().value!);
    }
    const masterEv = toEvent(r);
    const recurring = !sid && (!!masterEv.rrule || masterEv.rdates.length > 0);
    for (const o of occ) {
      const ov = o.override_id ? recs[o.override_id] : undefined;
      const ev = ov ? toEvent(ov, r) : masterEv;
      if (ev.status === "cancelled") continue;
      out.push({
        key: `${r.id}/${o.recurrence_id}`, ev, master: masterEv, recurrenceId: recurring ? o.recurrence_id : null, recurring,
        start: o.start, startTz: o.start_tz, end: o.end, endTz: o.end_tz, allDay: isAllDay(o.start),
        startMs: Date.parse(o.start_utc), endMs: Date.parse(o.end_utc), cal, invite: at?.invite ?? null,
      });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs || a.key.localeCompare(b.key));
}

/** Local dates an occurrence covers (all-day: start to the exclusive end; timed: every day it touches). */
export function daysOf(o: Occ): [string, string] {
  if (o.allDay) return [o.start, addDays(o.end, -1) < o.start ? o.start : addDays(o.end, -1)];
  const last = localDate(Math.max(o.startMs, o.endMs - 1));
  return [localDate(o.startMs), last];
}

/** Side-by-side columns for overlapping timed events of one day: each gets its column and the cluster's width. */
export function layoutDay<T extends { startMs: number; endMs: number }>(items: T[]): { item: T; col: number; cols: number }[] {
  const sorted = [...items].sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs);
  const out: { item: T; col: number; cols: number }[] = [];
  let cluster: { item: T; col: number; cols: number }[] = [], ends: number[] = [], clusterEnd = -Infinity;
  const flush = () => { for (const c of cluster) c.cols = ends.length; out.push(...cluster); cluster = []; ends = []; };
  for (const item of sorted) {
    const end = Math.max(item.endMs, item.startMs + 15 * 60000); // a zero-length event still takes room
    if (item.startMs >= clusterEnd) { flush(); clusterEnd = -Infinity; }
    let col = ends.findIndex((e) => e <= item.startMs);
    if (col < 0) { col = ends.length; ends.push(end); } else ends[col] = end;
    cluster.push({ item, col, cols: 0 });
    clusterEnd = Math.max(clusterEnd, end);
  }
  flush();
  return out;
}

// ---- repeat rules: the presets the editor offers; anything else shows as its cal-core description ----
export type Preset = "none" | "daily" | "weekdays" | "weekly" | "biweekly" | "monthly" | "yearly" | "custom";
const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export function rulePreset(rrule: string | null): Preset {
  if (!rrule) return "none";
  const p = Object.fromEntries(rrule.split(";").map((x) => x.split("=") as [string, string]));
  const extra = Object.keys(p).filter((k) => !["FREQ", "INTERVAL", "BYDAY", "UNTIL", "COUNT", "WKST", "BYMONTHDAY", "BYMONTH"].includes(k));
  if (extra.length) return "custom";
  const iv = p.INTERVAL ?? "1";
  if (p.FREQ === "DAILY" && iv === "1" && !p.BYDAY) return "daily";
  if (p.FREQ === "WEEKLY" && iv === "1" && p.BYDAY === "MO,TU,WE,TH,FR") return "weekdays";
  if (p.FREQ === "WEEKLY" && (!p.BYDAY || !p.BYDAY.includes(","))) return iv === "1" ? "weekly" : iv === "2" ? "biweekly" : "custom";
  if (p.FREQ === "MONTHLY" && iv === "1" && !p.BYDAY) return "monthly";
  if (p.FREQ === "YEARLY" && iv === "1" && !p.BYDAY) return "yearly";
  return "custom";
}
/** The rule for a preset, keeping the end (UNTIL or COUNT) of the old rule. */
export function presetRule(p: Preset, start: string, old: string | null): string | null {
  const end = (old ?? "").split(";").filter((x) => /^(UNTIL|COUNT)=/.test(x));
  const day = BYDAY[weekday(start.slice(0, 10)) - 1];
  const base = p === "daily" ? "FREQ=DAILY" : p === "weekdays" ? "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" : p === "weekly" ? `FREQ=WEEKLY;BYDAY=${day}`
    : p === "biweekly" ? `FREQ=WEEKLY;INTERVAL=2;BYDAY=${day}` : p === "monthly" ? "FREQ=MONTHLY" : p === "yearly" ? "FREQ=YEARLY" : null;
  if (p === "custom") return old;
  return base ? [base, ...end].join(";") : null;
}
export type RuleEnd = { kind: "never" } | { kind: "until"; date: string } | { kind: "count"; n: number };
export function ruleEnd(rrule: string | null): RuleEnd {
  const u = /UNTIL=(\d{4})(\d{2})(\d{2})/.exec(rrule ?? ""), c = /COUNT=(\d+)/.exec(rrule ?? "");
  return u ? { kind: "until", date: `${u[1]}-${u[2]}-${u[3]}` } : c ? { kind: "count", n: +c[1]! } : { kind: "never" };
}
/**
 * The rule with a new end. UNTIL follows RFC 5545: a date for all-day series, UTC for zoned ones (the end of that day
 * in the series' zone), local time for floating ones.
 */
export function withEnd(rrule: string, end: RuleEnd, start: string, startTz: string | null): string {
  const parts = rrule.split(";").filter((x) => !/^(UNTIL|COUNT)=/.test(x));
  if (end.kind === "count") parts.push(`COUNT=${Math.max(1, Math.floor(end.n))}`);
  if (end.kind === "until") parts.push(`UNTIL=${untilValue(`${end.date}T23:59:59`, start, startTz)}`);
  return parts.join(";");
}
/** UNTIL for the last moment that may still start an occurrence, given as a wall time in the series' zone. */
export function untilValue(wall: string, start: string, startTz: string | null): string {
  const compact = (w: string) => w.replace(/[-:]/g, "");
  if (isAllDay(start)) return compact(wall.slice(0, 10));
  const w = wall.length === 16 ? `${wall}:00` : wall;
  if (!startTz) return compact(w);
  return compact(new Date(zonedMs(w, startTz)).toISOString().slice(0, 19)) + "Z";
}
/** Instant of a wall time in a zone (the earlier one in a DST overlap, after the gap in a DST gap). */
export function zonedMs(wall: string, tz: string): number {
  let ms = naive(wall);
  for (let i = 0; i < 3; i++) ms += wallDiff(wallIn(ms, tz), wall.slice(0, 16)) * 60000;
  return ms;
}

/** The record fields of a new event, with the times in the browser's zone (or as dates when all-day). */
export function newEventFields(o: { title: string; start: string; end: string; allDay: boolean; tz?: string }) {
  const tz = o.allDay ? null : (o.tz ?? viewerTz());
  return {
    uid: `${crypto.randomUUID()}@remio`, title: o.title, notes: "", start: o.start, start_tz: tz, end: o.end, end_tz: tz,
    rdates: [], exdates: [], status: "confirmed", transparency: o.allDay ? "free" : "busy", private: false,
  };
}

/** The occurrence a selection points at: the event (master) id and, in a series, the recurrence id. */
export function findOcc(recs: Record<string, Rec>, cals: Map<string, CalendarT>, id: string, rid: string | null, invited?: Map<string, InvitedAt>): Occ | null {
  const m = recs[id];
  if (!m || isDeleted(m)) return null;
  const ov = rid ? Object.values(recs).find((r) => !isDeleted(r) && str(r, "series_id") === id && wallDiff(str(r, "recurrence_id") ?? "", rid) === 0) : undefined;
  const at = (ov && str(ov, "start")) || rid || str(m, "start") || "";
  if (!at) return null;
  const c = naive(at), day = 86400000;
  const found = occurrences({ [m.id]: m, ...(ov ? { [ov.id]: ov } : {}) }, new Map([...cals].map(([k, x]) => [k, { ...x, hidden: false }])), c - 3 * day, c + 3 * day + Math.max(0, naive(str(m, "end") ?? at) - naive(str(m, "start") ?? at)), viewerTz(),
    invited && new Map([...invited].map(([k, x]) => [k, { ...x, cal: { ...x.cal, hidden: false } }])));
  return found.find((o) => (rid ? o.recurrenceId !== null && wallDiff(o.recurrenceId, rid) === 0 : true)) ?? null;
}
/** Instant of a wall time: in its zone, or in the browser's for floating times. */
export const instantOf = (wall: string, tz: string | null) => (tz ? zonedMs(wall.length === 10 ? `${wall}T00:00` : wall, tz) : localMs(wall));

// ---- tasks as a layer (D-094): on for every list by default, switched off per list ----

/** A dated task in the calendar: in the all-day lane without a time, as a narrow row with one (D-094). */
export type TaskOcc = { key: string; task: Task; date: string; time: string | null; startMs: number; endMs: number; color: string; listName: string };
export const TASK_ROW_MS = 30 * 60000;

/** Dated tasks of the visible lists between two dates (`to` exclusive), completed ones too: they stay struck through. */
export function taskItems(tasks: Task[], lists: ListT[], off: ReadonlySet<string>, from: string, to: string): TaskOcc[] {
  const byId = new Map(lists.map((l) => [l.id, l]));
  const out: TaskOcc[] = [];
  for (const x of tasks) {
    const d = x.remindDate;
    const l = byId.get(x.listId);
    if (!d || !l || off.has(x.listId) || d < from || d >= to) continue;
    const time = x.remindTime ? x.remindTime.slice(0, 5) : null;
    const startMs = localMs(time ? `${d}T${time}` : d);
    out.push({ key: `t:${x.id}`, task: x, date: d, time, startMs, endMs: startMs + (time ? TASK_ROW_MS : 86400000), color: l.color ?? "#8e8e93", listName: l.name });
  }
  return out.sort((a, b) => a.startMs - b.startMs || Number(!!a.task.completedAt) - Number(!!b.task.completedAt) || (a.task.title < b.task.title ? -1 : 1));
}

// ---- converting between a task and an event (D-095): the original stays, a `converted` link joins them ----

/** An event from a task: its time for an hour, its date as an all-day event, no date as today. Floating task time is read in the viewer's zone. */
export function eventFromTask(x: Task, today: string, tz = viewerTz()) {
  const date = x.remindDate ?? today;
  if (!x.remindTime) return { ...newEventFields({ title: x.title, start: date, end: addDays(date, 1), allDay: true }), notes: x.notes };
  const start = `${date}T${x.remindTime.slice(0, 5)}`;
  return { ...newEventFields({ title: x.title, start, end: shiftWall(start, 60), allDay: false, tz }), notes: x.notes };
}

/** A task from an occurrence: dated on its day, with its start time unless it is all-day (in the viewer's wall time, task time floats). */
export function taskFromEvent(o: Occ, tz = viewerTz()) {
  const wall = o.allDay ? o.start.slice(0, 10) : wallIn(o.startMs, tz);
  return {
    title: o.ev.title, notes: [o.ev.notes, o.ev.location].filter(Boolean).join("\n"),
    remind_date: wall.slice(0, 10), remind_time: o.allDay ? null : wall.slice(11, 16),
  };
}
