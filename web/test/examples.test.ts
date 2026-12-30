import { describe, expect, it } from "vitest";
import { allTaskExamples, taskExample } from "../src/lib/examples";
import { parseSmart } from "../src/lib/smart";

describe.each(["cs", "en"] as const)("task examples (%s)", (lang) => {
  it("smart entry understands every one", () => {
    for (const { title, rest, line } of allTaskExamples(lang)) {
      const r = parseSmart(line, "2026-11-28");
      expect(r.title, line).toBe(title);
      expect(r.fields.remind_date, line).toBeTruthy();
      expect(r.tags.length > 0, line).toBe(rest.includes("#"));
      expect("priority" in r.fields, line).toBe(rest.includes("!"));
      expect("repeat_rule" in r.fields, line).toBe(/každ|every/.test(rest));
    }
  });
  it("never repeats the task right away", () => {
    expect(taskExample(lang, () => 0)).not.toBe(taskExample(lang, () => 0));
  });
});
