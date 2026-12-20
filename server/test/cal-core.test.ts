import { describe, expect, it } from "vitest";
import { calCore, CalCoreError } from "../src/lib/cal-core.js";

// The WASM build of cal-core as the server loads it; the rules themselves are tested in Rust (cal-core/tests).
describe("cal-core in the server", () => {
  it("reads and writes .ics through WASM", () => {
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Práce", "BEGIN:VEVENT", "UID:a@example",
      "DTSTART;TZID=Europe/Prague:20260105T093000", "DTEND;TZID=Europe/Prague:20260105T100000",
      "RRULE:FREQ=WEEKLY;COUNT=3", "SUMMARY:Porada\\, tým", "END:VEVENT", "END:VCALENDAR", "",
    ].join("\r\n");
    const parsed = calCore.icsParse(ics);
    expect(parsed.name).toBe("Práce");
    expect(parsed.events[0]).toMatchObject({ uid: "a@example", title: "Porada, tým", start_tz: "Europe/Prague", rrule: "FREQ=WEEKLY;COUNT=3" });
    expect(parsed.events[0]!.raw).toContain("SUMMARY:Porada\\, tým");

    const out = calCore.icsWrite({ name: "Práce", now: "2026-12-20T10:00:00Z", events: parsed.events });
    expect(out).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Prague");
    expect(calCore.icsParse(out).events[0]).toMatchObject({ title: "Porada, tým", start: "2026-01-05T09:30:00" });
  });

  it("reports errors with their code", () => {
    expect(() => calCore.icsParse("not a calendar")).toThrow(CalCoreError);
    try { calCore.icsParse("x"); } catch (e) { expect((e as CalCoreError).code).toBe("invalid_input"); }
    expect(calCore.describe({ rule: "FREQ=WEEKLY;BYDAY=MO,WE", start: "2026-01-05T09:00:00", start_tz: "Europe/Prague", lang: "cs" }))
      .toBe("Každý týden v pondělí a středu");
  });
});
