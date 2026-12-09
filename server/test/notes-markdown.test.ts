import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { fillFragment, frontMatter, parseFrontMatter, parseMarkdown, toMarkdown } from "../src/modules/notes/markdown.js";
import { docJson } from "../src/modules/notes/text.js";

const toDoc = (md: string, ctx = {}) => { const doc = new Y.Doc(); fillFragment(doc.getXmlFragment("default"), parseMarkdown(md, ctx).blocks); return doc; };
const again = (md: string, ctx = {}) => toMarkdown(docJson(toDoc(md, ctx)));

describe("markdown", () => {
  it("round-trips the blocks a note has", () => {
    const md = [
      "# Nadpis", "",
      "Text s **tučným**, *kurzívou*, ~~škrtnutím~~, `kódem` a [odkazem](https://example.com/a).", "",
      "- první", "- druhý", "  - vnořený", "", "1. jedna", "2. dvě", "",
      "- [x] hotovo", "- [ ] ještě ne", "",
      "> citace", "",
      "> [!warning]", "> pozor", "",
      "```js", "const a = 1;", "```", "",
      "| a | b |", "| --- | --- |", "| 1 | 2 |", "",
      "---",
    ].join("\n") + "\n";
    expect(again(md)).toBe(md);
  });

  it("builds marks as attributes of one text per run and the right node types", () => {
    const json = docJson(toDoc("Ahoj **svět** a *vy*"));
    const p = json.content![0]!;
    expect(p.type).toBe("paragraph");
    expect(p.content!.map((n) => [n.text, (n.marks ?? []).map((m) => m.type)])).toEqual([["Ahoj ", []], ["svět", ["bold"]], [" a ", []], ["vy", ["italic"]]]);
  });

  it("turns task lists into task items with their state and callouts into callout nodes", () => {
    const json = docJson(toDoc("- [x] a\n- [ ] b\n\n> [!info]\n> text"));
    const [list, callout] = json.content!;
    expect(list!.type).toBe("taskList");
    expect(list!.content!.map((i) => i.attrs!.checked)).toEqual(["true" === "true", false].map(Boolean));
    expect(callout!.type).toBe("callout");
    expect(callout!.attrs!.kind).toBe("info");
  });

  it("links [[Titles]] that name a note and leaves the others as text", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const resolveTitle = (t: string) => (t.toLowerCase() === "cíl" ? id : null);
    const json = JSON.stringify(docJson(toDoc("viz [[Cíl]] a [[Nikdo]]", { resolveTitle })));
    expect(json).toContain(`"type":"noteLink"`);
    expect(json).toContain(id);
    expect(json).toContain("[[Nikdo]]");
    expect(again("viz [[Cíl]]", { resolveTitle })).toBe("viz [[Cíl]]\n");
  });

  it("brings images and attachments of the archive in as note files, and drops what did not come along", () => {
    const resolveFile = (p: string) => p === "attachments/a.png" ? { id: "f1", name: "a.png", image: true, size: 3 } : p === "attachments/b.pdf" ? { id: "f2", name: "b.pdf", image: false, size: 4 } : null;
    const json = JSON.stringify(docJson(toDoc("![](attachments/a.png)\n\n[b.pdf](attachments/b.pdf)\n\n![x](attachments/missing.png)", { resolveFile })));
    expect(json).toContain(`"src":"/api/v1/notes/files/f1"`);
    expect(json).toContain(`"type":"attachment"`);
    expect(json).not.toContain("missing");
  });

  it("writes files of a note as relative paths", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const doc = new Y.Doc();
    fillFragment(doc.getXmlFragment("default"), [{ type: "image", attrs: { src: `/api/v1/notes/files/${id}`, alt: "obr" } }, { type: "attachment", attrs: { id, name: "a b.pdf" } }]);
    expect(toMarkdown(docJson(doc), { filePath: (f) => (f === id ? "attachments/a b.pdf" : null) })).toBe("![obr](attachments/a%20b.pdf)\n\n[a b.pdf](attachments/a%20b.pdf)\n");
  });

  it("does not let markdown smuggle script or javascript links into a note", () => {
    const json = JSON.stringify(docJson(toDoc("[x](javascript:alert(1)) <script>alert(1)</script> ![i](javascript:alert(1))")));
    expect(json).not.toMatch(/javascript:/);
    expect(json).not.toContain("<script");
  });
});

describe("front matter", () => {
  it("reads scalars, lists and quotes, and ignores a document without one", () => {
    const src = '---\nStav: "hotovo"\nPočet: 3\nHotovo: true\nDatum: 2026-12-09\nTags: [a, b]\nLidé:\n  - "Anna"\n  - Bob\nPrázdné:\n---\nTělo';
    expect(parseFrontMatter(src)).toEqual({ props: { Stav: "hotovo", Počet: 3, Hotovo: true, Datum: "2026-12-09", Tags: ["a", "b"], Lidé: ["Anna", "Bob"], Prázdné: null }, body: "Tělo" });
    expect(parseFrontMatter("# jen text")).toEqual({ props: {}, body: "# jen text" });
  });
  it("writes what it reads back", () => {
    const fm = frontMatter([{ name: "Stav", value: "hotovo: ano" }, { name: "Počet", value: 3 }, { name: "Štítky", value: ["a", "b"] }, { name: "Datum", value: "2026-12-09" }, { name: "Nic", value: null }]);
    expect(parseFrontMatter(fm + "x").props).toEqual({ Stav: "hotovo: ano", Počet: 3, Štítky: ["a", "b"], Datum: "2026-12-09" });
  });
});
