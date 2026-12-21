import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Rec } from "../src/lib/merge";

// the Node build of cal-core stands in for the browser one (same Rust, same JSON)
const require = createRequire(import.meta.url);
const core = require(fileURLToPath(new URL("../../remio-core/cal-core/pkg/node/cal_core.js", import.meta.url)));

let cal: typeof import("../src/lib/calendar");
let series: typeof import("../src/lib/series");
beforeAll(async () => {
  vi.stubGlobal("navigator", { language: "cs" });
  const cc = await import("../src/lib/calcore");
  cc.setCalCore(core);
  cal = await import("../src/lib/calendar");
  series = await import("../src/lib/series");
});

const h = "1000.0000.aaaa";
const rec = (id: string, f: Record<string, unknown>, o: Partial<Rec> = {}): Rec =>
  ({ entity: "event", id, list_id: "C1", seq: 1, deleted: null, fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { v, hlc: h }])), ...o });
const PRG = "Europe/Prague";
const calT = (o: Partial<import("../src/lib/calendar").CalendarT> = {}) => ({
  id: "C1", name: "Práce", color: "#1b8a3d", icon: null, position: "a", kind: "local", role: "owner" as const, hidden: false,
  notifyChanges: false, defaultAlarms: { timed: [-15], all_day: [-900] }, memberId: "M1", shared: false,
  readOnly: false, syncedAt: null, syncError: null, refreshMin: null, ...o,
});
const standup = () => rec("S", {
  uid: "standup@x", title: "Stand-up", notes: "", location: "Zasedačka", start: "2026-12-14T09:00", start_tz: PRG, end: "2026-12-14T09:30", end_tz: PRG,
  rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", rdates: [], exdates: [], status: "confirmed", transparency: "busy", private: false,
});
const utc = (s: string) => Date.parse(s);

describe("calendars from outside and invitations (stage 2)", () => {
  it("marks subscriptions and holidays read-only and reads their sync state", () => {
    const c = (kind: string, f: Record<string, unknown> = {}) => cal.toCalendar(rec("K", { name: "X", kind, ...f }, { entity: "calendar" }), undefined, 1);
    expect(c("subscription", { synced_at: "2027-01-01T10:00:00Z", sync_error: "timeout", refresh_min: 60 })).toMatchObject({ readOnly: true, syncedAt: "2027-01-01T10:00:00Z", syncError: "timeout", refreshMin: 60 });
    expect(c("holidays").readOnly).toBe(true);
    expect(c("caldav").readOnly).toBe(false); // edited here and written back (D-093)
    expect(c("local").readOnly).toBe(false);
  });
  it("shows an invited event of a calendar I am not a member of in my chosen calendar, overrides too", () => {
    const m = { ...standup(), list_id: "ORG" };
    m.fields.attendees_can_edit = { v: true, hlc: h };
    const ov = rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00", start: "2026-12-16T11:00", start_tz: PRG, end: "2026-12-16T11:30", end_tz: PRG }, { list_id: "ORG" });
    const mine = calT({ id: "MINE", name: "Moje", color: "#c0204a" });
    const invite = { id: "A1", eventId: "S", calendarId: "ORG", response: "accepted" as const, displayCalendarId: "MINE" };
    const occ = cal.occurrences({ S: m, O1: ov }, new Map([["MINE", mine]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG, new Map([["S", { cal: mine, invite }]]));
    expect(occ).toHaveLength(5);
    expect(occ.every((o) => o.cal.id === "MINE" && o.invite?.id === "A1")).toBe(true);
    expect(occ[2]!.start).toBe("2026-12-16T11:00:00");
    expect(occ[0]!.master.attendeesEdit).toBe(true);
    // without the invitation the organizer's calendar is unknown here, and a hidden display calendar hides it
    expect(cal.occurrences({ S: m }, new Map([["MINE", mine]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG)).toEqual([]);
    expect(cal.occurrences({ S: m }, new Map(), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG, new Map([["S", { cal: { ...mine, hidden: true }, invite }]]))).toEqual([]);
  });
  it("finds an invited occurrence for the detail pane, even in a hidden calendar", () => {
    const m = { ...standup(), list_id: "ORG" };
    const mine = calT({ id: "MINE", hidden: true });
    const invite = { id: "A1", eventId: "S", calendarId: "ORG", response: "declined" as const, displayCalendarId: null };
    const o = cal.findOcc({ S: m }, new Map(), "S", "2026-12-16T09:00", new Map([["S", { cal: mine, invite }]]));
    expect(o?.invite?.response).toBe("declined");
    expect(o?.start).toBe("2026-12-16T09:00:00");
  });
});

describe("occurrences", () => {
  it("expands a series in the range, with a moved and a cancelled override and an exdate", () => {
    const m = standup();
    m.fields.exdates = { v: ["2026-12-15T09:00"], hlc: h };
    const recs = {
      S: m,
      O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00:00", start: "2026-12-16T10:00", start_tz: PRG, end: "2026-12-16T10:30", end_tz: PRG, title: "Stand-up (later)" }),
      O2: rec("O2", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-17T09:00", start: "2026-12-17T09:00", start_tz: PRG, end: "2026-12-17T09:30", end_tz: PRG, status: "cancelled" }),
    };
    const occ = cal.occurrences(recs, new Map([["C1", calT()]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG);
    expect(occ.map((o) => o.start)).toEqual(["2026-12-14T09:00:00", "2026-12-16T10:00:00", "2026-12-18T09:00:00"]);
    const moved = occ[1]!;
    expect(moved.ev.title).toBe("Stand-up (later)");
    expect(moved.ev.location).toBe("Zasedačka"); // inherited from the master (D-101)
    expect(moved.ev.id).toBe("O1");
    expect(moved.recurrenceId).toBe("2026-12-16T09:00:00");
    expect(moved.recurring).toBe(true);
    expect(moved.startMs).toBe(utc("2026-12-16T09:00:00Z")); // 10:00 in Prague
  });
  it("leaves out hidden calendars and the overrides of a deleted series", () => {
    const m = standup();
    const recs = { S: { ...m, deleted: "5.0000.a" }, O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00", start: "2026-12-16T10:00", start_tz: PRG, end: "2026-12-16T10:30", end_tz: PRG }) };
    expect(cal.occurrences(recs, new Map([["C1", calT()]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG)).toEqual([]);
    expect(cal.occurrences({ S: standup() }, new Map([["C1", calT({ hidden: true })]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG)).toEqual([]);
  });
  it("covers the days of a multi-day all-day event", () => {
    const recs = { A: rec("A", { uid: "a", title: "Chata", start: "2026-12-19", end: "2026-12-21", rdates: [], exdates: [] }) };
    const [o] = cal.occurrences(recs, new Map([["C1", calT()]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-28T00:00:00Z"), PRG);
    expect(o!.allDay).toBe(true);
    expect(cal.daysOf(o!)).toEqual(["2026-12-19", "2026-12-20"]);
  });
  it("finds the selected occurrence of a series, also when its override moved far away", () => {
    const recs = { S: standup(), O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00", start: "2026-12-30T15:00", start_tz: PRG, end: "2026-12-30T16:00", end_tz: PRG }) };
    const o = cal.findOcc(recs, new Map([["C1", calT({ hidden: true })]]), "S", "2026-12-16T09:00:00");
    expect(o?.start).toBe("2026-12-30T15:00:00");
    expect(cal.findOcc(recs, new Map([["C1", calT()]]), "S", "2026-12-17T09:00")?.start).toBe("2026-12-17T09:00:00");
  });
});

describe("layout and time", () => {
  it("puts overlapping events side by side and keeps separate clusters full width", () => {
    const e = (a: number, b: number) => ({ startMs: a * 3600000, endMs: b * 3600000 });
    const l = cal.layoutDay([e(9, 11), e(10, 12), e(10.5, 11), e(13, 14)]);
    expect(l.map((x) => [x.col, x.cols])).toEqual([[0, 3], [1, 3], [2, 3], [0, 1]]);
  });
  it("does wall-clock arithmetic and finds instants in a zone across DST", () => {
    expect(cal.shiftWall("2026-03-28T23:30", 60)).toBe("2026-03-29T00:30");
    expect(cal.wallDiff("2026-12-14T09:00:00", "2026-12-14T10:15")).toBe(75);
    expect(new Date(cal.zonedMs("2026-03-29T03:30", PRG)).toISOString()).toBe("2026-03-29T01:30:00.000Z"); // after the spring gap: +2
    expect(cal.wallIn(utc("2026-07-01T10:00:00Z"), PRG)).toBe("2026-07-01T12:00");
    expect(cal.isoWeek("2026-12-19")).toBe(51);
    expect(cal.isoWeek("2027-01-01")).toBe(53);
    expect(cal.weekStart("2026-12-19", 1)).toBe("2026-12-14");
    expect(cal.weekStart("2026-12-19", 7)).toBe("2026-12-13");
  });
});

describe("rules", () => {
  it("recognises the presets and keeps the end when switching", () => {
    expect(cal.rulePreset("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR")).toBe("weekdays");
    expect(cal.rulePreset("FREQ=WEEKLY;INTERVAL=2;BYDAY=WE")).toBe("biweekly");
    expect(cal.rulePreset("FREQ=MONTHLY;BYDAY=2TU")).toBe("custom");
    expect(cal.presetRule("weekly", "2026-12-16T10:00", "FREQ=DAILY;COUNT=5")).toBe("FREQ=WEEKLY;BYDAY=WE;COUNT=5");
    expect(cal.presetRule("none", "2026-12-16", "FREQ=DAILY")).toBeNull();
  });
  it("writes UNTIL as RFC 5545 wants it", () => {
    expect(cal.withEnd("FREQ=DAILY;COUNT=3", { kind: "until", date: "2026-12-31" }, "2026-12-14T09:00", PRG)).toBe("FREQ=DAILY;UNTIL=20261231T225959Z");
    expect(cal.withEnd("FREQ=DAILY", { kind: "until", date: "2026-12-31" }, "2026-12-14", null)).toBe("FREQ=DAILY;UNTIL=20261231");
    expect(cal.withEnd("FREQ=DAILY", { kind: "until", date: "2026-12-31" }, "2026-12-14T09:00", null)).toBe("FREQ=DAILY;UNTIL=20261231T235959");
    expect(cal.ruleEnd("FREQ=DAILY;UNTIL=20261231T225959Z")).toEqual({ kind: "until", date: "2026-12-31" });
    // every rule written here must still read in cal-core
    expect(() => core.validate(JSON.stringify({ start: "2026-12-14T09:00", start_tz: PRG, end: "2026-12-14T10:00", end_tz: PRG, rrule: "FREQ=DAILY;UNTIL=20261231T225959Z" }))).not.toThrow();
    expect(JSON.parse(core.validate(JSON.stringify({ start: "2026-12-14T09:00", start_tz: PRG, end: "2026-12-14T10:00", end_tz: PRG, rrule: "FREQ=DAILY;UNTIL=20261231T225959Z" }))).error).toBeUndefined();
  });
});

describe("series edits (D-101)", () => {
  const occOf = (recs: Record<string, Rec>, day: string) =>
    cal.occurrences(recs, new Map([["C1", calT()]]), utc(`${day}T00:00:00Z`), utc(`${day}T23:00:00Z`), PRG).find((o) => o.start.startsWith(day))!;

  it("this one: an override with only the changed fields", () => {
    const recs = { S: standup() };
    const ch = series.editOccurrence(recs, occOf(recs, "2026-12-16"), "this", { title: "Demo" });
    expect(ch).toHaveLength(1);
    expect(ch[0]!.fields).toMatchObject({ uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00:00", title: "Demo", start: "2026-12-16T09:00:00" });
    expect(ch[0]!.fields).not.toHaveProperty("location");
    expect(ch[0]!.id).not.toBe("S");
  });
  it("this and following: the old series ends the minute before, the new one carries on with the change", () => {
    const m = standup();
    m.fields.exdates = { v: ["2026-12-15T09:00", "2026-12-21T09:00"], hlc: h };
    const recs: Record<string, Rec> = {
      S: m,
      O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-22T09:00", start: "2026-12-22T11:00", start_tz: PRG, end: "2026-12-22T11:30", end_tz: PRG }),
    };
    const ch = series.editOccurrence(recs, occOf(recs, "2026-12-17"), "following", { start: "2026-12-17T10:00", end: "2026-12-17T10:30" });
    const [old, neu, delOv, newOv] = ch;
    expect(old!.id).toBe("S");
    expect(old!.fields).toEqual({ rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261217T075959Z", exdates: ["2026-12-15T09:00"], rdates: [] });
    expect(neu!.fields).toMatchObject({ split_from: "S", start: "2026-12-17T10:00", end: "2026-12-17T10:30", rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", exdates: ["2026-12-21T10:00"], title: "Stand-up" });
    expect(neu!.fields.uid).not.toBe("standup@x");
    expect(delOv).toMatchObject({ id: "O1", deleted: true });
    expect(newOv!.fields).toMatchObject({ series_id: neu!.id, uid: neu!.fields.uid, recurrence_id: "2026-12-22T10:00", start: "2026-12-22T12:00" });
    // the two series together still give one stand-up a day, the new ones an hour later
    const after: Record<string, Rec> = { S: rec("S", { ...Object.fromEntries(Object.entries(m.fields).map(([k, x]) => [k, x.v])), ...old!.fields }) };
    after[neu!.id] = rec(neu!.id, neu!.fields as Record<string, unknown>);
    const days = cal.occurrences(after, new Map([["C1", calT()]]), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), PRG).map((o) => o.start);
    expect(days).toEqual(["2026-12-14T09:00:00", "2026-12-16T09:00:00", "2026-12-17T10:00:00", "2026-12-18T10:00:00"]);
  });
  it("this and following shares COUNT between the two series", () => {
    const m = standup();
    m.fields.rrule = { v: "FREQ=DAILY;COUNT=10", hlc: h };
    const recs = { S: m };
    const ch = series.editOccurrence(recs, occOf(recs, "2026-12-17"), "following", { title: "Later" });
    expect(ch[0]!.fields.rrule).toBe("FREQ=DAILY;COUNT=3");
    expect(ch[1]!.fields.rrule).toBe("FREQ=DAILY;COUNT=7");
  });
  it("all: moving one occurrence moves the master, the exdates and every override by the same amount", () => {
    const m = standup();
    m.fields.exdates = { v: ["2026-12-15T09:00"], hlc: h };
    const recs: Record<string, Rec> = { S: m, O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00", title: "Demo" }) };
    const ch = series.editOccurrence(recs, occOf(recs, "2026-12-17"), "all", { start: "2026-12-17T09:30", end: "2026-12-17T10:00" });
    expect(ch[0]).toMatchObject({ id: "S", fields: { start: "2026-12-14T09:30", end: "2026-12-14T10:00", exdates: ["2026-12-15T09:30"] } });
    expect(ch[1]).toMatchObject({ id: "O1", deleted: true });
    expect(ch[2]!.fields).toMatchObject({ series_id: "S", recurrence_id: "2026-12-16T09:30", title: "Demo" });
  });
  it("all without a time change touches only the master", () => {
    const recs: Record<string, Rec> = { S: standup(), O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-16T09:00", title: "Demo" }) };
    expect(series.editOccurrence(recs, occOf(recs, "2026-12-17"), "all", { location: "Online" })).toEqual([{ entity: "event", id: "S", calendarId: "C1", fields: { location: "Online" } }]);
  });
  it("following on the first occurrence is the whole series", () => {
    const recs = { S: standup() };
    const ch = series.editOccurrence(recs, occOf(recs, "2026-12-14"), "following", { title: "X" });
    expect(ch).toEqual([{ entity: "event", id: "S", calendarId: "C1", fields: { title: "X" } }]);
  });
  it("deletes: one occurrence as an exdate, the following ones by ending the series, all to the trash", () => {
    const recs: Record<string, Rec> = { S: standup(), O1: rec("O1", { uid: "standup@x", series_id: "S", recurrence_id: "2026-12-22T09:00", title: "Demo" }) };
    expect(series.deleteOccurrence(recs, occOf(recs, "2026-12-16"), "this")).toEqual([{ entity: "event", id: "S", calendarId: "C1", fields: { exdates: ["2026-12-16T09:00:00"] } }]);
    const f = series.deleteOccurrence(recs, occOf(recs, "2026-12-17"), "following");
    expect(f[0]!.fields.rrule).toBe("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261217T075959Z");
    expect(f[1]).toMatchObject({ id: "O1", deleted: true });
    expect(series.deleteOccurrence(recs, occOf(recs, "2026-12-17"), "all").map((c) => [c.id, c.deleted])).toEqual([["S", true], ["O1", true]]);
  });
});

describe("tasks as a layer and conversion (D-094, D-095)", () => {
  const task = (o: Partial<import("../src/lib/model").Task>) => ({ id: "T", listId: "L", title: "Úkol", notes: "", remindDate: null, remindTime: null, completedAt: null, ...o }) as import("../src/lib/model").Task;
  const lists = [{ id: "L", name: "Doma", color: "#ff9500" }, { id: "M", name: "Práce", color: null }] as unknown as import("../src/lib/model").ListT[];
  it("lists dated tasks of visible lists in the range, timed as a short row, undated left out", () => {
    const items = cal.taskItems([
      task({ id: "a", remindDate: "2026-12-17", remindTime: "14:00:00" }),
      task({ id: "b", remindDate: "2026-12-17", completedAt: "2026-12-17T08:00:00Z", title: "Hotovo" }),
      task({ id: "c", remindDate: "2026-12-17", title: "Ahoj" }),
      task({ id: "d" }),
      task({ id: "e", listId: "M", remindDate: "2026-12-18" }),
      task({ id: "f", remindDate: "2026-12-21" }),
    ], lists, new Set(["M"]), "2026-12-14", "2026-12-21");
    expect(items.map((i) => i.task.id)).toEqual(["c", "b", "a"]);
    const a = items.find((i) => i.task.id === "a")!;
    expect([a.time, a.endMs - a.startMs, a.color, a.listName]).toEqual(["14:00", cal.TASK_ROW_MS, "#ff9500", "Doma"]);
    expect(items[0]!.endMs - items[0]!.startMs).toBe(86400000);
  });
  it("an untimed task becomes an all-day event, a timed one an hour in the viewer's zone", () => {
    const ad = cal.eventFromTask(task({ remindDate: "2026-12-17", notes: "n" }), "2026-12-01", PRG);
    expect([ad.start, ad.end, ad.title, ad.notes]).toEqual(["2026-12-17", "2026-12-18", "Úkol", "n"]);
    const tm = cal.eventFromTask(task({ remindDate: "2026-12-17", remindTime: "23:30:00" }), "2026-12-01", PRG);
    expect([tm.start, tm.start_tz, tm.end]).toEqual(["2026-12-17T23:30", PRG, "2026-12-18T00:30"]);
    expect(cal.eventFromTask(task({}), "2026-12-01", PRG).start).toBe("2026-12-01");
  });
  it("an event becomes a task with its local date and time, the place in the notes", () => {
    const [o] = cal.occurrences({ S: standup() }, new Map([["C1", calT()]]), utc("2026-12-16T00:00:00Z"), utc("2026-12-17T00:00:00Z"));
    expect(cal.taskFromEvent(o!, PRG)).toEqual({ title: "Stand-up", notes: "Zasedačka", remind_date: "2026-12-16", remind_time: "09:00" });
  });
});

describe("moving an event to another day", () => {
  it("shifts whole days and keeps the times", async () => {
    const { droppedOn } = await import("../src/components/calendar/dnd");
    const o = { start: "2026-12-31T14:00", end: "2027-01-01T11:00" } as Parameters<typeof droppedOn>[0];
    expect(droppedOn(o, "2027-01-01", "2027-01-03")).toEqual({ start: "2027-01-02T14:00", end: "2027-01-03T11:00" });
    expect(droppedOn(o, "2026-12-31", "2026-12-31")).toBeNull();
  });
});
