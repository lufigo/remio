import { describe, expect, it } from "vitest";
import { nextPosition, shape, shownDefs, type PropDef } from "../src/lib/props";

const d = (id: string, position: string): PropDef => ({ id, name: id, type: "text", options: [], colored: false, is_global: false, default_value: null, position });

describe("properties", () => {
  it("shows the definitions the note has a key for, even an empty one", () => {
    expect(shownDefs([d("a", "a0"), d("b", "a1"), d("c", "a2")], { c: null, a: "x" }).map((x) => x.id)).toEqual(["a", "c"]);
  });
  it("puts a new definition after the last one, whatever the order of the list", () => {
    expect(nextPosition([])).toBe("a0");
    const next = nextPosition([d("a", "a5"), d("b", "a1")]);
    expect(next > "a5").toBe(true);
  });
  it("reads a stored value that does not fit the type as empty", () => {
    expect(shape("number", "5")).toBeNull();
    expect(shape("number", 5)).toBe(5);
    expect(shape("text", 5)).toBeNull();
    expect(shape("checkbox", "true")).toBe(false);
    expect(shape("multi", ["a", 1, "b"])).toEqual(["a", "b"]);
    expect(shape("multi", "a")).toEqual([]);
  });
});
