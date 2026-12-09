import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("duplicate a note or a folder", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());
  const api = (s: Session, m: string, p: string, body?: object) => h.call(m, `/notes${p}`, body, s.access_token);

  it("copies a folder with its notes, values and files next to the original and keeps the rules", async () => {
    const [a, b] = await Promise.all(["alice", "bob"].map((n) => h.login(n)));
    const coll = uid(), folder = uid(), sub = uid(), note = uid();
    await api(a!, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    await api(a!, "POST", "/nodes", { id: folder, collection_id: coll, kind: "folder", title: "F", position: "a0" });
    await api(a!, "POST", "/nodes", { id: sub, collection_id: coll, kind: "folder", parent_id: folder, title: "S", position: "a0" });
    await api(a!, "POST", "/nodes", { id: note, collection_id: coll, kind: "note", parent_id: sub, title: "N", position: "a0" });
    expect((await api(a!, "PATCH", `/nodes/${folder}`, { color: "#ff9f0a", icon: "star" })).status).toBe(204);
    expect((await api(a!, "PATCH", `/nodes/${folder}`, { color: "red" })).status).toBe(400);
    const file = (await h.raw("POST", `/notes/nodes/${note}/files?name=a.bin`, a!.access_token, Buffer.from("bytes"))).json().id as string;
    const doc = new Y.Doc(), p = new Y.XmlElement("paragraph"), t = new Y.XmlText();
    doc.getXmlFragment("default").insert(0, [p]); p.insert(0, [t]); t.insert(0, "obsah");
    await h.pool.query("insert into note_docs (note_id, state, text, props) values ($1, $2, 'obsah', '{}')", [note, Buffer.from(Y.encodeStateAsUpdate(doc))]);

    const dup = (s: Session, from: string, extra: object = {}) => api(s, "POST", `/nodes/${from}/duplicate`, { id: uid(), position: "a1", title: "F (kopie)", ...extra });
    expect((await dup(await h.login("dave"), folder)).status).toBe(404);
    expect((await dup(b!, folder)).status).toBe(404); // not a member

    const id = uid();
    expect((await dup(a!, folder, { id })).status).toBe(201);
    const nodes = (await api(a!, "GET", "/tree")).body.nodes as any[];
    const copy = nodes.find((n) => n.id === id);
    expect([copy.title, copy.parent_id, copy.position, copy.color, copy.icon]).toEqual(["F (kopie)", null, "a1", "#ff9f0a", "star"]);
    const sub2 = nodes.find((n) => n.parent_id === id);
    expect(sub2.title).toBe("S");
    const note2 = nodes.find((n) => n.parent_id === sub2.id);
    expect(note2.title).toBe("N");
    expect(nodes).toHaveLength(6);
    expect((await h.pool.query("select text from note_docs where note_id = $1", [note2.id])).rows[0].text).toBe("obsah");
    const files = (await h.pool.query("select id, storage_key from note_files where note_id = $1", [note2.id])).rows;
    expect(files).toHaveLength(1);
    expect(files[0].id).not.toBe(file);
    expect(existsSync(path.join(h.dataDir, "attachments", files[0].storage_key))).toBe(true);
    // the same id twice is a conflict and leaves nothing half done
    expect((await dup(a!, folder, { id })).status).toBe(409);
    expect((await h.pool.query("select count(*)::int n from note_files")).rows[0].n).toBe(2);
    // a trashed item cannot be copied
    await api(a!, "DELETE", `/nodes/${folder}`);
    expect((await dup(a!, folder)).status).toBe(409);
  });
});
