import { describe, expect, it } from "vitest";
import { parseSmart } from "../src/lib/smart";

const TODAY = "2026-11-28"; // a Saturday
const p = (s: string) => parseSmart(s, TODAY);

describe("smart entry", () => {
  it("the example from the design: date, time, repeat and tag", () => {
    const r = p("Dobít O2 zítra v 12 každý rok #live");
    expect(r.title).toBe("Dobít O2");
    expect(r.tags).toEqual(["live"]);
    expect(r.fields).toMatchObject({ remind_date: "2026-11-29", remind_time: "12:00", repeat_rule: { freq: "year", interval: 1, mode: "schedule", end: { type: "never" } } });
  });
  it("English", () => {
    const r = p("Call dentist tomorrow at 5pm every 2 weeks");
    expect(r.title).toBe("Call dentist");
    expect(r.fields).toMatchObject({ remind_date: "2026-11-29", remind_time: "17:00", repeat_rule: { freq: "week", interval: 2 } });
  });
  it("priority and plain text stay out of the way", () => {
    expect(p("Koupit mléko !!")).toMatchObject({ title: "Koupit mléko", fields: { priority: 2 } });
    expect(p("Koupit mléko")).toEqual({ title: "Koupit mléko", fields: {}, tags: [] });
  });
  it("weekdays are strictly after today", () => {
    expect(p("schůzka v sobotu").fields.remind_date).toBe("2026-12-05");
    expect(p("schůzka v pondělí").fields.remind_date).toBe("2026-11-30");
    expect(p("meeting on friday").fields.remind_date).toBe("2026-12-04");
  });
  it("day.month. rolls to next year when past, and rejects impossible dates", () => {
    expect(p("faktura 5. 12.").fields.remind_date).toBe("2026-12-05");
    expect(p("daně 1.3.").fields.remind_date).toBe("2027-03-01");
    expect(p("31.2. nic").title).toBe("31.2. nic");
  });
  it("ISO date, relative days, monthly rule takes the day of month", () => {
    expect(p("x 2027-01-15").fields.remind_date).toBe("2027-01-15");
    expect(p("x za 3 dny").fields.remind_date).toBe("2026-12-01");
    expect(p("nájem každý měsíc").fields).toMatchObject({ remind_date: "2026-11-28", repeat_rule: { freq: "month", monthday: 28 } });
  });
  it("a time alone means today, a bad time stays in the title", () => {
    expect(p("zavolat 9:30").fields).toMatchObject({ remind_date: TODAY, remind_time: "09:30" });
    expect(p("kód v 99").title).toBe("kód v 99");
  });
  it("a line made only of keywords keeps the original as title", () => {
    expect(p("zítra").title).toBe("zítra");
  });
});
