import { describe, expect, it } from "vitest";
import { advance, parseRule, step, type RepeatRule } from "../src/lib/recurrence";

const rule = (o: Partial<RepeatRule>): RepeatRule => ({ freq: "day", interval: 1, mode: "schedule", end: { type: "never" }, ...o });

describe("step", () => {
  it("days and plain weeks", () => {
    expect(step(rule({ interval: 3 }), "2026-11-29")).toBe("2026-12-02");
    expect(step(rule({ freq: "week", interval: 2 }), "2026-12-30")).toBe("2027-01-13");
  });
  it("months clamp to the month end and do not drift", () => {
    const r = rule({ freq: "month", monthday: 31 });
    expect(step(r, "2027-01-31")).toBe("2027-02-28");
    expect(step(r, "2027-02-28")).toBe("2027-03-31"); // back to the 31st
    expect(step(rule({ freq: "month" }), "2026-12-15")).toBe("2027-01-15"); // across the year
    expect(step(rule({ freq: "month", interval: 13 }), "2026-01-10")).toBe("2027-02-10");
  });
  it("years, including 29 February", () => {
    expect(step(rule({ freq: "year" }), "2028-02-29")).toBe("2029-02-28");
    expect(step(rule({ freq: "year", interval: 4 }), "2024-02-29")).toBe("2028-02-29");
  });
  it("weekdays: next matching day, every second week skips the odd week", () => {
    // 2026-11-30 is a Monday
    const mw = rule({ freq: "week", weekdays: [1, 3] });
    expect(step(mw, "2026-11-30")).toBe("2026-12-02"); // Mon -> Wed
    expect(step(mw, "2026-12-02")).toBe("2026-12-07"); // Wed -> next Mon
    expect(step(mw, "2026-12-01")).toBe("2026-12-02"); // from a non-listed day
    const biweekly = rule({ freq: "week", interval: 2, weekdays: [1, 3] });
    expect(step(biweekly, "2026-12-02")).toBe("2026-12-14"); // Wed -> Monday two weeks on
    expect(step(rule({ freq: "week", weekdays: [7] }), "2026-11-29")).toBe("2026-12-06"); // Sunday -> next Sunday
  });
});

describe("advance", () => {
  const today = "2026-11-28";
  it("schedule mode keeps the rhythm and skips what is already past", () => {
    expect(advance(rule({}), "2026-11-28", today)!.date).toBe("2026-11-29");
    expect(advance(rule({}), "2026-11-20", today)!.date).toBe("2026-11-29"); // overdue by 8 days
    expect(advance(rule({ freq: "week" }), "2026-11-23", today)!.date).toBe("2026-11-30"); // Monday task done on Saturday
    expect(advance(rule({}), "2026-12-05", today)!.date).toBe("2026-12-06"); // done early: counts from the due date
    expect(advance(rule({}), null, today)!.date).toBe("2026-11-29");
  });
  it("completion mode counts from the day of completion", () => {
    expect(advance(rule({ freq: "week", mode: "completion" }), "2026-10-01", today)!.date).toBe("2026-12-05");
  });
  it("ends by date", () => {
    const r = rule({ end: { type: "date", date: "2026-11-29" } });
    expect(advance(r, "2026-11-28", today)!.date).toBe("2026-11-29");
    expect(advance(r, "2026-11-29", "2026-11-29")).toBeNull();
  });
  it("ends by count and counts down", () => {
    const r = rule({ end: { type: "count", count: 2 } });
    const a = advance(r, "2026-11-28", today)!;
    expect(a.rule.end).toEqual({ type: "count", count: 1 });
    expect(advance(a.rule, a.date, a.date)).toBeNull(); // the last occurrence completes the task
    expect(advance(rule({ end: { type: "count", count: 1 } }), "2026-11-28", today)).toBeNull();
  });
});

describe("parseRule", () => {
  it("normalizes valid rules and fills defaults", () => {
    expect(parseRule({ freq: "week", weekdays: [3, 1, 3], monthday: undefined })).toEqual({ freq: "week", interval: 1, weekdays: [1, 3], mode: "schedule", end: { type: "never" } });
    expect(parseRule({ freq: "month", interval: 2, monthday: 30, mode: "completion", end: { type: "count", count: 5 } }))
      .toEqual({ freq: "month", interval: 2, monthday: 30, mode: "completion", end: { type: "count", count: 5 } });
  });
  it("rejects what other clients could write wrongly", () => {
    for (const bad of [null, 5, {}, { freq: "hour" }, { freq: "day", interval: 0 }, { freq: "day", interval: 1.5 }, { freq: "week", weekdays: [8] },
      { freq: "month", monthday: 32 }, { freq: "day", end: { type: "date", date: "soon" } }, { freq: "day", end: { type: "count", count: 0 } }]) {
      expect(parseRule(bad)).toBeNull();
    }
  });
});
