import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("note comments (D-062)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());
  const api = (s: Session, m: string, p: string, body?: object) => h.call(m, `/notes${p}`, body, s.access_token);
  async function world() {
    const [a, b, c, d] = await Promise.all(["alice", "bob", "carol", "dave"].map((n) => h.login(n)));
    const coll = uid(), note = uid();
    await api(a!, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    await api(a!, "POST", "/nodes", { id: note, collection_id: coll, parent_id: null, kind: "note", title: "N", position: "a0" });
    const id = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id;
    await api(a!, "PUT", `/collections/${coll}/members/${await id(b!)}`, { role: "editor" });
    await api(a!, "PUT", `/collections/${coll}/members/${await id(c!)}`, { role: "viewer" });
    return { a: a!, b: b!, c: c!, d: d!, coll, note };
  }
  const post = (s: Session, note: string, body: object) => api(s, "POST", `/nodes/${note}/comments`, body);
  const anchor = { from: "AQID", to: "BAUG" };

  it("lets anyone who reads the note comment, with an anchor outside the text, and hides it from strangers", async () => {
    const w = await world();
    const t1 = uid();
    expect((await post(w.c, w.note, { id: t1, body: "Je to správně?", quote: "věta", anchor })).status).toBe(201); // a viewer
    expect((await post(w.d, w.note, { id: uid(), body: "x" })).status).toBe(404);
    expect((await api(w.d, "GET", `/nodes/${w.note}/comments`)).status).toBe(404);
    const reply = uid();
    expect((await post(w.b, w.note, { id: reply, parent_id: t1, body: "Ano." })).status).toBe(201);
    const list = (await api(w.a, "GET", `/nodes/${w.note}/comments`)).body;
    expect(list.map((c: any) => [c.author, c.parent_id, c.body, c.anchor])).toEqual([["carol", null, "Je to správně?", anchor], ["bob", t1, "Ano.", null]]);
    // threads are one level deep, a reply cannot carry an anchor, input is checked
    expect((await post(w.a, w.note, { id: uid(), parent_id: reply, body: "x" })).status).toBe(422);
    expect((await post(w.a, w.note, { id: uid(), parent_id: t1, body: "x", anchor })).status).toBe(422);
    expect((await post(w.a, w.note, { id: uid(), body: " " })).status).toBe(400);
    expect((await post(w.a, w.note, { id: uid(), body: "x", anchor: { from: "<script>", to: "AQ" } })).status).toBe(400);
    expect((await post(w.a, w.note, { id: t1, body: "again" })).status).toBe(409);
    expect((await post(w.a, w.note, { id: uid(), parent_id: uid(), body: "x" })).status).toBe(404);
  });

  it("lets the author and editors resolve, the author and the owner delete, and a thread takes its replies along", async () => {
    const w = await world();
    const t1 = uid(), r1 = uid();
    await post(w.c, w.note, { id: t1, body: "q" });
    await post(w.b, w.note, { id: r1, parent_id: t1, body: "a" });
    const viewer2 = await h.login("erin");
    expect((await api(viewer2, "PATCH", `/comments/${t1}`, { resolved: true })).status).toBe(404);
    expect((await api(w.b, "PATCH", `/comments/${t1}`, { resolved: true })).status).toBe(204); // editor
    expect((await api(w.c, "PATCH", `/comments/${t1}`, { resolved: false })).status).toBe(204); // author, a viewer
    expect((await api(w.a, "PATCH", `/comments/${r1}`, { resolved: true })).status).toBe(422); // a reply is no thread
    const other = uid();
    await post(w.b, w.note, { id: other, body: "bob's" });
    expect((await api(w.c, "PATCH", `/comments/${other}`, { resolved: true })).status).toBe(403); // a viewer, not the author
    expect((await api(w.c, "DELETE", `/comments/${other}`)).status).toBe(403);
    expect((await api(w.b, "DELETE", `/comments/${t1}`)).status).toBe(403); // an editor may not remove somebody else's
    expect((await api(w.a, "DELETE", `/comments/${t1}`)).status).toBe(204); // the owner may
    expect((await api(w.a, "GET", `/nodes/${w.note}/comments`)).body.map((c: any) => c.id)).toEqual([other]);
    expect((await api(w.b, "DELETE", `/comments/${other}`)).status).toBe(204); // own
  });

  it("stops at a trashed note and follows the note away with it", async () => {
    const w = await world();
    await post(w.a, w.note, { id: uid(), body: "x" });
    await api(w.a, "DELETE", `/nodes/${w.note}`);
    expect((await api(w.a, "GET", `/nodes/${w.note}/comments`)).status).toBe(409);
    expect((await post(w.a, w.note, { id: uid(), body: "y" })).status).toBe(409);
  });
});
