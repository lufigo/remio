import { describe, expect, it } from "vitest";
import { childrenOf, highlight, isInside, pathOf, type NNode } from "../src/lib/notes-tree";

const n = (id: string, parent: string | null, kind: NNode["kind"], position = 0, name = id): NNode => ({ id, collection_id: "c", parent_id: parent, kind, name, icon: null, position });
const nodes = [n("n1", null, "note", 1), n("f1", null, "folder", 5), n("f2", "f1", "folder"), n("n2", "f2", "note"), n("f0", null, "folder", 2)];

describe("notes tree", () => {
  it("lists folders before notes, then by position", () => {
    expect(childrenOf(nodes, "c", null).map((x) => x.id)).toEqual(["f0", "f1", "n1"]);
  });
  it("builds the path from the top", () => {
    expect(pathOf(nodes, "n2").map((x) => x.id)).toEqual(["f1", "f2", "n2"]);
  });
  it("knows what a folder cannot be moved into", () => {
    expect(isInside(nodes, "f1", "f2")).toBe(true);
    expect(isInside(nodes, "f1", "f1")).toBe(true);
    expect(isInside(nodes, "f2", "f0")).toBe(false);
  });
  it("highlights word prefixes without accents", () => {
    expect(highlight("Plán vydání zítra", "plan vyd")).toEqual([
      { text: "Plán", hit: true }, { text: " ", hit: false }, { text: "vyd", hit: true }, { text: "ání zítra", hit: false },
    ]);
    expect(highlight("Neplán", "plan")).toEqual([{ text: "Neplán", hit: false }]); // not at the start of a word
  });
});
