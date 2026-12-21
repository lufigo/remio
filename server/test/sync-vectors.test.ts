import { readFileSync } from "node:fs";
import { generateKeyBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";
import { cmpHlc, parseHlc } from "../src/lib/hlc.js";

// Shared with Android and Apple (D-028, D-029): every implementation must give the same answers.
const v: { hlc_parse: any[]; hlc_compare: any[]; fractional_between: any[] } = JSON.parse(readFileSync(new URL("../../remio-core/vectors/sync.json", import.meta.url), "utf8"));

describe("sync vectors", () => {
  it.each(v.hlc_parse)("parses $in", (c: any) => {
    expect(parseHlc(c.in)).toEqual(c.invalid ? null : { wall: c.wall, counter: c.counter, device: c.tag });
  });
  it.each(v.hlc_compare)("compares $a and $b", (c: any) => {
    expect(Math.sign(cmpHlc(c.a, c.b))).toBe(c.cmp);
    expect(Math.sign(cmpHlc(c.b, c.a))).toBe(-c.cmp || 0);
  });
  it.each(v.fractional_between)("key between $a and $b", (c: any) => {
    if (c.error) expect(() => generateKeyBetween(c.a, c.b)).toThrow();
    else expect(generateKeyBetween(c.a, c.b)).toBe(c.key);
  });
});
