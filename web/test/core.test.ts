import { describe, expect, it } from "vitest";
import { addDays, dateStr } from "../src/lib/dates";
import { Clock, cmp, parse } from "../src/lib/hlc";
import { isDeleted, mergeRec, type Rec } from "../src/lib/merge";
import { inSmart, toTask, type Task } from "../src/lib/model";
import { uuid7 } from "../src/lib/uuid";

const rec = (fields: Rec["fields"], over: Partial<Rec> = {}): Rec => ({ entity: "task", id: "i", list_id: "l", seq: 1, fields, deleted: null, ...over });
const h = (wall: number, c = 0, tag = "aaaa") => `${wall}.${String(c).padStart(4, "0")}.${tag}`;

describe("hlc", () => {
  it("parses and orders by wall, counter, tag", () => {
    expect(parse(h(5, 2, "ab"))).toEqual({ wall: 5, counter: 2, tag: "ab" });
    expect(parse("junk")).toBeNull();
    expect(cmp(h(2), h(1))).toBeGreaterThan(0);
    expect(cmp(h(1, 2), h(1, 10))).toBeLessThan(0); // numeric, not string, counter
    expect(cmp(h(1, 0, "b"), h(1, 0, "a"))).toBeGreaterThan(0);
  });
  it("ticks strictly forward, even when the clock stalls or goes back", () => {
    let t = 1000;
    const c = new Clock("tab1", () => t);
    const a = c.tick(), b = c.tick();
    t = 500;
    const d = c.tick();
    expect([a, b, d].every((x, i, xs) => i === 0 || cmp(x, xs[i - 1]!) > 0)).toBe(true);
  });
  it("observe moves past a remote HLC that is ahead", () => {
    const c = new Clock("tab1", () => 1000);
    c.observe(h(5000, 3));
    expect(cmp(c.tick(), h(5000, 3))).toBeGreaterThan(0);
  });
});

describe("uuid7", () => {
  it("is a valid v7 uuid with the time in front and sorts by time", () => {
    const a = uuid7(1_700_000_000_000), b = uuid7(1_700_000_001_000);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
    expect(parseInt(a.replace("-", "").slice(0, 12), 16)).toBe(1_700_000_000_000);
  });
});

describe("mergeRec", () => {
  it("keeps the higher HLC per field, in any order", () => {
    const a = rec({ title: { v: "A", hlc: h(10) }, notes: { v: "n", hlc: h(5) } });
    const b = rec({ title: { v: "B", hlc: h(20) } }, { seq: 7 });
    for (const m of [mergeRec(a, b), mergeRec(b, a)]) {
      expect(m.fields.title!.v).toBe("B");
      expect(m.fields.notes!.v).toBe("n");
      expect(m.seq).toBeGreaterThanOrEqual(1);
    }
    expect(mergeRec(a, b)).toEqual(mergeRec(b, a));
  });
  it("delete is final and takes the highest tombstone", () => {
    const live = rec({ title: { v: "A", hlc: h(10) } });
    const dead = rec({}, { deleted: h(15) });
    expect(mergeRec(live, dead).deleted).toBe(h(15));
    expect(mergeRec(dead, live).deleted).toBe(h(15));
    expect(mergeRec(dead, rec({}, { deleted: h(30) })).deleted).toBe(h(30));
  });
  it("delete and restore are two registers: the newer one decides, in any order", () => {
    const base = rec({ title: { v: "A", hlc: h(1) } });
    const del = rec({}, { deleted: h(10) }), res = rec({}, { restored: h(20) }), del2 = rec({}, { deleted: h(30) });
    expect(isDeleted(mergeRec(mergeRec(base, del), res))).toBe(false);
    expect(isDeleted(mergeRec(mergeRec(base, res), del))).toBe(false); // restore arrives first
    expect(isDeleted(mergeRec(mergeRec(mergeRec(base, del), res), del2))).toBe(true); // deleted again later
    expect(isDeleted(mergeRec(mergeRec(mergeRec(base, del2), del), res))).toBe(true);
    expect(isDeleted(base)).toBe(false);
  });
  it("does not alias the incoming record", () => {
    const inc = rec({ title: { v: "A", hlc: h(1) } });
    const m = mergeRec(undefined, inc);
    m.fields.title!.v = "changed";
    expect(inc.fields.title!.v).toBe("A");
  });
});

describe("smart lists", () => {
  const task = (o: Partial<Task>): Task => ({ ...toTask(rec({})), ...o });
  it("filters like the design", () => {
    const today = "2026-11-28";
    expect(inSmart(task({ remindDate: today }), "today", today)).toBe(true);
    expect(inSmart(task({ remindDate: "2026-11-01" }), "today", today)).toBe(true); // overdue
    expect(inSmart(task({ remindDate: "2026-12-01" }), "today", today)).toBe(false);
    expect(inSmart(task({ remindDate: "2026-12-01" }), "scheduled", today)).toBe(true);
    expect(inSmart(task({}), "scheduled", today)).toBe(false);
    expect(inSmart(task({ urgent: true }), "urgent", today)).toBe(true);
    expect(inSmart(task({}), "all", today)).toBe(true);
    const done = task({ completedAt: "2026-11-27T10:00:00Z", urgent: true, remindDate: today });
    expect(["today", "scheduled", "all", "urgent"].map((k) => inSmart(done, k as any, today))).toEqual([false, false, false, false]);
    expect(inSmart(done, "done", today)).toBe(true);
  });
  it("reads a record into a task with safe defaults", () => {
    expect(toTask(rec({ title: { v: "X", hlc: h(1) }, urgent: { v: true, hlc: h(1) }, repeat_rule: { v: { freq: "day" }, hlc: h(1) } })))
      .toMatchObject({ title: "X", urgent: true, notes: "", priority: 0, recurring: true, completedAt: null });
  });
});

describe("dates", () => {
  it("formats local dates and adds days across month ends", () => {
    expect(dateStr(new Date(2026, 10, 28))).toBe("2026-11-28");
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});
