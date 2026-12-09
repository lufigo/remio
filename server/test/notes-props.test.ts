import * as Y from "yjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanProps } from "../src/modules/notes/props.js";
import { setup, uid, url, type Session } from "./helpers.js";

const D = (id: string, type: any, options: string[] = []) => ({ id, type, options: options.map((name) => ({ name, color: null })) });

describe("cleanProps", () => {
  const ids = Array.from({ length: 9 }, () => uid());
  const defs = [D(ids[0]!, "text"), D(ids[1]!, "number"), D(ids[2]!, "date"), D(ids[3]!, "checkbox"), D(ids[4]!, "select", ["a", "b"]),
    D(ids[5]!, "multi", ["x", "y"]), D(ids[6]!, "url"), D(ids[7]!, "user"), D(ids[8]!, "note")];
  it("keeps what fits the type and nulls the rest", () => {
    const ok = cleanProps(defs, { [ids[0]!]: "t", [ids[1]!]: 4, [ids[2]!]: "2026-12-09", [ids[3]!]: false, [ids[4]!]: "a", [ids[5]!]: ["x", "x", "y"], [ids[6]!]: "https://x", [ids[7]!]: uid(), [ids[8]!]: uid() });
    expect(ok[ids[5]!]).toEqual(["x", "y"]);
    expect(Object.values(ok).every((v) => v !== null)).toBe(true);
    const bad = cleanProps(defs, { [ids[0]!]: 5, [ids[1]!]: "5", [ids[2]!]: "9.12.", [ids[3]!]: "yes", [ids[4]!]: "z", [ids[5]!]: ["z"], [ids[7]!]: "bob", [ids[8]!]: {} });
    expect(Object.values(bad).every((v) => v === null)).toBe(true);
  });
  it("drops keys that are no definition and caps long text", () => {
    expect(cleanProps(defs, { foo: "x", [ids[0]!]: "x".repeat(2001), [ids[1]!]: Infinity })).toEqual({ [ids[0]!]: null, [ids[1]!]: null });
    expect(cleanProps(defs, { [ids[0]!]: "" })).toEqual({ [ids[0]!]: null });
  });
});

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("note properties (D-062)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());
  const api = (s: Session, m: string, p: string, body?: object) => h.call(m, `/notes${p}`, body, s.access_token);
  async function world() {
    const [a, b, c, d] = await Promise.all(["alice", "bob", "carol", "dave"].map((n) => h.login(n)));
    const coll = uid(), folder = uid(), note = uid();
    await api(a!, "POST", "/collections", { id: coll, name: "Wiki", position: "a0" });
    await api(a!, "POST", "/nodes", { id: folder, collection_id: coll, parent_id: null, kind: "folder", title: "Folder", position: "a0" });
    await api(a!, "POST", "/nodes", { id: note, collection_id: coll, parent_id: folder, kind: "note", title: "N", position: "a0" });
    const bid = (await h.call("GET", "/me", undefined, b!.access_token)).body.id;
    const cid = (await h.call("GET", "/me", undefined, c!.access_token)).body.id;
    await api(a!, "PUT", `/collections/${coll}/members/${bid}`, { role: "editor" });
    await api(a!, "PUT", `/collections/${coll}/members/${cid}`, { role: "viewer" });
    return { a: a!, b: b!, c: c!, d: d!, coll, folder, note };
  }
  const def = (id = uid(), over: object = {}) => ({ id, name: "Status", type: "select", options: [{ name: "open", color: null }, { name: "done", color: "#34c759" }], position: "a0", ...over });

  it("lets the owner and editors manage definitions, viewers read, strangers see nothing", async () => {
    const w = await world();
    const id = uid();
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def(id))).status).toBe(201);
    expect((await api(w.b, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "Owner", type: "user" }))).status).toBe(201);
    expect((await api(w.c, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "Z" }))).status).toBe(403);
    expect((await api(w.d, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "Z" }))).status).toBe(404);
    const list = await api(w.c, "GET", `/collections/${w.coll}/properties`);
    expect(list.body.map((x: any) => [x.name, x.type, x.used])).toEqual([["Status", "select", 0], ["Owner", "user", 0]]);
    expect((await api(w.d, "GET", `/collections/${w.coll}/properties`)).status).toBe(404);
    // the field is the collection owner's: only they change or delete it
    expect((await api(w.b, "PATCH", `/properties/${id}`, { name: "x" })).status).toBe(404);
    expect((await api(w.c, "PATCH", `/properties/${id}`, { name: "x" })).status).toBe(404);
    expect((await api(w.a, "PATCH", `/properties/${id}`, { name: "Stav", options: [{ name: "a" }] })).status).toBe(204);
    expect((await api(w.b, "DELETE", `/properties/${id}`)).status).toBe(404);
    expect((await api(w.a, "DELETE", `/properties/${id}`)).status).toBe(204);
  });

  it("keeps names unique per owner (case-insensitive), validates input and caps the count", async () => {
    const w = await world();
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def())).status).toBe(201);
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "STATUS" }))).status).toBe(409);
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: " " }))).status).toBe(400);
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "T", type: "bogus" }))).status).toBe(400);
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "D", options: [{ name: "a" }, { name: "A" }] }))).status).toBe(400);
    const text = uid();
    await api(w.a, "POST", `/collections/${w.coll}/properties`, def(text, { name: "Plain", type: "text", options: [{ name: "ignored" }] }));
    expect((await api(w.a, "PATCH", `/properties/${text}`, { options: [{ name: "a" }] })).status).toBe(422);
    expect((await api(w.a, "GET", `/collections/${w.coll}/properties`)).body.find((x: any) => x.id === text).options).toEqual([]);
    for (let i = 0; i < 48; i++) await api(w.a, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: `p${i}`, type: "text" }));
    expect((await api(w.a, "POST", `/collections/${w.coll}/properties`, def(uid(), { name: "one too many", type: "text" }))).status).toBe(409);
  });

  it("describes a note: facts, path, definitions; a sharee gets only the properties the note carries", async () => {
    const w = await world();
    const a = uid(), b = uid();
    await api(w.a, "POST", `/collections/${w.coll}/properties`, def(a, { name: "Used", type: "text" }));
    await api(w.a, "POST", `/collections/${w.coll}/properties`, def(b, { name: "Secret column", type: "text" }));
    await h.pool.query("insert into note_docs (note_id, state, text, props) values ($1, '\\x'::bytea, 'one two  three', $2)", [w.note, JSON.stringify({ [a]: "hello" })]);
    const info = (await api(w.c, "GET", `/nodes/${w.note}/info`)).body;
    expect(info.created_by).toBe("alice");
    expect(info.words).toBe(3);
    expect(info.path).toEqual(["Wiki", "Folder"]);
    expect(info.properties.map((x: any) => x.name)).toEqual(["Used", "Secret column"]);
    // a sharee of this one note
    const dave = (await h.call("GET", "/me", undefined, w.d.access_token)).body.id;
    expect((await api(w.a, "PUT", `/nodes/${w.note}/shares/${dave}`, { role: "viewer" })).status).toBeLessThan(300);
    const shared = (await api(w.d, "GET", `/nodes/${w.note}/info`)).body;
    expect(shared.path).toBeNull();
    expect(shared.properties.map((x: any) => x.name)).toEqual(["Used"]);
    expect((await api(w.d, "GET", `/collections/${w.coll}/properties`)).status).toBe(404);
    // counts of the definitions that hold a value
    expect((await api(w.a, "GET", `/collections/${w.coll}/properties`)).body.find((x: any) => x.id === a).used).toBe(1);
    // a stranger gets 404, a folder is no note
    expect((await api((await h.login("erin"))!, "GET", `/nodes/${w.note}/info`)).status).toBe(404);
    expect((await api(w.a, "GET", `/nodes/${w.folder}/info`)).status).toBe(409);
  });

  const settings = (s: Session) => api(s, "GET", "/properties");
  it("manages definitions in the settings: scope (global or chosen collections), who sees them, defaults", async () => {
    const w = await world();
    const second = uid(), g = uid(), l = uid();
    await api(w.a, "POST", "/collections", { id: second, name: "Other", position: "a1" });
    const mk = (id: string, over: object) => api(w.a, "POST", "/properties", { id, name: "N" + id.slice(0, 4), type: "text", position: "a" + id.slice(0, 3), ...over });
    expect((await mk(g, { name: "Everywhere", is_global: true })).status).toBe(201);
    expect((await mk(l, { name: "Only wiki", collections: [w.coll] })).status).toBe(201);
    const names = async (s: Session, c: string) => (await api(s, "GET", `/collections/${c}/properties`)).body.map((x: any) => x.name).sort();
    expect(await names(w.a, w.coll)).toEqual(["Everywhere", "Only wiki"]);
    expect(await names(w.a, second)).toEqual(["Everywhere"]);
    expect(await names(w.c, w.coll)).toEqual(["Everywhere", "Only wiki"]); // members of a shared collection see its fields
    const list = (await settings(w.a)).body;
    expect(list.collections.map((c: any) => c.id).sort()).toEqual([w.coll, second].sort());
    expect(list.properties.find((p: any) => p.id === l).collections).toEqual([w.coll]);
    expect((await settings(w.b)).body.properties).toEqual([]);
    // only collections one owns can be linked
    expect((await api(w.b, "POST", "/properties", { id: uid(), name: "x", type: "text", position: "a", collections: [w.coll] })).status).toBe(422);
    expect((await mk(uid(), { name: "bad", collections: [uid()] })).status).toBe(422);
    // widen, narrow
    expect((await api(w.a, "PATCH", `/properties/${l}`, { collections: [w.coll, second] })).status).toBe(204);
    expect(await names(w.a, second)).toEqual(["Everywhere", "Only wiki"]);
    expect((await api(w.a, "PATCH", `/properties/${g}`, { is_global: false, collections: [] })).status).toBe(204);
    expect(await names(w.a, w.coll)).toEqual(["Only wiki"]);
    // defaults must fit the type
    expect((await api(w.a, "PATCH", `/properties/${l}`, { default_value: 5 })).status).toBe(422);
    expect((await api(w.a, "PATCH", `/properties/${l}`, { default_value: "hi" })).status).toBe(204);
    expect((await settings(w.a)).body.properties.find((p: any) => p.id === l).default_value).toBe("hi");
    const sel = uid();
    expect((await mk(sel, { name: "State", type: "select", options: [{ name: "a" }, { name: "b" }], default_value: "c" })).status).toBe(422);
    expect((await mk(sel, { name: "State", type: "select", options: [{ name: "a" }, { name: "b" }], default_value: "a", colored: true })).status).toBe(201);
    expect((await api(w.a, "PATCH", `/properties/${sel}`, { options: [{ name: "x", was: "a" }, { name: "b", color: "#ff3b30" }] })).status).toBe(204);
    const got = (await settings(w.a)).body.properties.find((p: any) => p.id === sel);
    expect(got.default_value).toBe("x"); // a rename follows into the default
    expect(got.options).toEqual([{ name: "x", color: null }, { name: "b", color: "#ff3b30" }]);
    expect((await api(w.a, "PATCH", `/properties/${sel}`, { options: [{ name: "x", color: "red" }] })).status).toBe(400);
  });

  it("rewrites values in the notes when an option is renamed or the type changes, and refuses lossy type changes", async () => {
    const w = await world();
    const sel = uid(), txt = uid(), n2 = uid();
    await api(w.a, "POST", "/nodes", { id: n2, collection_id: w.coll, parent_id: null, kind: "note", title: "N2", position: "a1" });
    await api(w.a, "POST", "/properties", { id: sel, name: "State", type: "select", options: [{ name: "new" }, { name: "done" }], collections: [w.coll], position: "a0" });
    await api(w.a, "POST", "/properties", { id: txt, name: "Count", type: "text", collections: [w.coll], position: "a1" });
    const put = async (note: string, props: Record<string, unknown>) => {
      const doc = new Y.Doc();
      for (const [k, v] of Object.entries(props)) doc.getMap("props").set(k, v);
      await h.pool.query("insert into note_docs (note_id, state, text, props) values ($1, $2, '', $3) on conflict (note_id) do update set state = $2, props = $3", [note, Buffer.from(Y.encodeStateAsUpdate(doc)), JSON.stringify(props)]);
    };
    await put(w.note, { [sel]: "new", [txt]: "4,5" });
    await put(n2, { [sel]: "done", [txt]: "many" });
    const read = async (note: string) => {
      const { rows } = await h.pool.query("select state from note_docs where note_id = $1", [note]);
      const doc = new Y.Doc(); Y.applyUpdate(doc, rows[0].state); return doc.getMap("props").toJSON();
    };
    expect((await api(w.a, "PATCH", `/properties/${sel}`, { options: [{ name: "open", was: "new" }, { name: "done" }] })).status).toBe(204);
    expect((await read(w.note))[sel]).toBe("open");
    expect((await read(n2))[sel]).toBe("done");
    expect((await api(w.a, "PATCH", `/properties/${sel}`, { options: [{ name: "open" }] })).status).toBe(204); // "done" is removed
    expect((await read(n2))[sel]).toBeNull();
    // text to number keeps what parses; date has no conversion
    expect((await api(w.a, "PATCH", `/properties/${txt}`, { type: "date" })).status).toBe(422);
    expect((await api(w.a, "PATCH", `/properties/${txt}`, { type: "number" })).status).toBe(204);
    expect((await read(w.note))[txt]).toBe(4.5);
    expect((await read(n2))[txt]).toBeNull();
    // number to text and back is allowed, to select derives the options from the values
    expect((await api(w.a, "PATCH", `/properties/${txt}`, { type: "text" })).status).toBe(204);
    expect((await read(w.note))[txt]).toBe("4.5");
    expect((await api(w.a, "PATCH", `/properties/${txt}`, { type: "select" })).status).toBe(204);
    expect((await settings(w.a)).body.properties.find((p: any) => p.id === txt).options).toEqual([{ name: "4.5", color: null }]);
    expect((await read(w.note))[txt]).toBe("4.5");
  });
});
