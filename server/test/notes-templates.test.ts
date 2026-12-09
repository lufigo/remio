import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { fillPlaceholders, remapFiles } from "../src/modules/notes/templates.js";
import { docJson, plainText } from "../src/modules/notes/text.js";
import { setup, uid, url, type Session } from "./helpers.js";

const el = (tag: string, attrs: Record<string, string> = {}, ...kids: (Y.XmlElement | Y.XmlText)[]) => { const e = new Y.XmlElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (kids.length) e.insert(0, kids); return e; };

describe("template helpers", () => {
  it("fills placeholders and keeps the marks of the text around them", () => {
    const doc = new Y.Doc(), t = new Y.XmlText();
    doc.getXmlFragment("default").insert(0, [el("paragraph", {}, t)]); // integrate first: a text outside a document cannot hold marks yet
    t.insert(0, "Dne ");
    t.insert(4, "{{datum}}", { bold: true });
    t.insert(13, " pro {{ Název }}.", { bold: null });
    fillPlaceholders(doc, { date: "2026-12-09", title: "Porada" });
    expect(plainText(doc)).toBe("Dne 2026-12-09 pro Porada.");
    const delta = (doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
    expect(delta.toDelta().find((d: any) => d.insert === "2026-12-09")?.attributes).toEqual({ bold: true });
  });
  it("points images and attachments at the copied files, leaving other sources alone", () => {
    const a = "11111111-1111-4111-8111-111111111111", b = "22222222-2222-4222-8222-222222222222", c = "33333333-3333-4333-8333-333333333333";
    const doc = new Y.Doc();
    doc.getXmlFragment("default").insert(0, [el("callout", {}, el("image", { src: `/api/v1/notes/files/${a}` }) as never), el("attachment", { id: b }), el("image", { src: "https://x/y.png" })]);
    remapFiles(doc, new Map([[a, c], [b, a]]));
    const json = JSON.stringify(docJson(doc));
    expect(json).toContain(`/api/v1/notes/files/${c}`);
    expect(json).toContain(`"id":"${a}"`);
    expect(json).toContain("https://x/y.png");
  });
});

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("new note from a template (D-062)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());
  const api = (s: Session, m: string, p: string, body?: object) => h.call(m, `/notes${p}`, body, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;

  it("copies content, values and files, fills the placeholders and keeps the rules of the tree", async () => {
    const [a, b, c] = await Promise.all(["alice", "bob", "carol"].map((n) => h.login(n)));
    const coll = uid(), other = uid(), tpl = uid(), folder = uid(), foreignFolder = uid();
    await api(a!, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    await api(a!, "POST", "/collections", { id: other, name: "D", position: "a1" });
    await api(a!, "POST", "/nodes", { id: tpl, collection_id: coll, kind: "note", title: "Zápis", position: "a0" });
    await api(a!, "POST", "/nodes", { id: folder, collection_id: coll, kind: "folder", title: "F", position: "a1" });
    await api(a!, "POST", "/nodes", { id: foreignFolder, collection_id: other, kind: "folder", title: "G", position: "a0" });
    await api(a!, "PUT", `/collections/${coll}/members/${await meId(b!)}`, { role: "editor" });
    await api(a!, "PUT", `/collections/${coll}/members/${await meId(c!)}`, { role: "viewer" });
    const def = uid();
    await api(a!, "POST", `/collections/${coll}/properties`, { id: def, name: "Stav", type: "select", options: [{ name: "nový" }], position: "a0" });
    const file = (await h.raw("POST", `/notes/nodes/${tpl}/files?name=a.bin`, a!.access_token, Buffer.from("bytes"))).json().id as string;
    const doc = new Y.Doc();
    const para = el("paragraph", {}, new Y.XmlText());
    doc.getXmlFragment("default").insert(0, [para, el("attachment", { id: file, name: "a.bin", size: "5" })]);
    (para.get(0) as Y.XmlText).insert(0, "{{název}} ze dne {{datum}}");
    doc.getMap("props").set(def, "nový");
    await h.pool.query("insert into note_docs (note_id, state, text, props) values ($1, $2, '', '{}')", [tpl, Buffer.from(Y.encodeStateAsUpdate(doc))]);

    const make = (s: Session, from: string, extra: object = {}) => api(s, "POST", `/nodes/${from}/instantiate`, { id: uid(), position: "a5", ...extra });
    expect((await make(a!, tpl)).status).toBe(409); // not a template yet
    expect((await api(a!, "PATCH", `/nodes/${folder}`, { template: true })).status).toBe(422);
    expect((await api(c!, "PATCH", `/nodes/${tpl}`, { template: true })).status).toBe(403);
    expect((await api(b!, "PATCH", `/nodes/${tpl}`, { template: true })).status).toBe(204);
    expect((await api(a!, "GET", "/tree")).body.nodes.find((n: any) => n.id === tpl).template).toBe(true);

    expect((await make(c!, tpl)).status).toBe(403);
    expect((await make(await h.login("dave"), tpl)).status).toBe(404);
    expect((await make(a!, tpl, { parent_id: foreignFolder })).status).toBe(409);
    expect((await make(a!, tpl, { parent_id: tpl })).status).toBe(409); // a note is no folder

    const id = uid();
    expect((await make(b!, tpl, { id, title: "Porada", parent_id: folder })).status).toBe(201);
    const row = (await h.pool.query("select text, props from note_docs where note_id = $1", [id])).rows[0];
    expect(row.text).toBe(`Porada ze dne ${new Date().toISOString().slice(0, 10)}`);
    expect(row.props).toEqual({ [def]: "nový" });
    const node = (await api(a!, "GET", "/tree")).body.nodes.find((n: any) => n.id === id);
    expect([node.title, node.parent_id, node.template]).toEqual(["Porada", folder, false]);
    const files = (await h.pool.query("select id, storage_key from note_files where note_id = $1", [id])).rows;
    expect(files).toHaveLength(1);
    expect(files[0].id).not.toBe(file);
    expect(existsSync(path.join(h.dataDir, "attachments", files[0].storage_key))).toBe(true);
    const state = (await h.pool.query("select state from note_docs where note_id = $1", [id])).rows[0].state;
    const copy = new Y.Doc(); Y.applyUpdate(copy, state);
    expect(JSON.stringify(docJson(copy))).toContain(files[0].id);
    expect(JSON.stringify(docJson(copy))).not.toContain(file);
    // the same id twice is a conflict, and nothing was left half done
    expect((await make(b!, tpl, { id })).status).toBe(409);
    expect((await h.pool.query("select count(*)::int n from note_files")).rows[0].n).toBe(2);
  });
});
