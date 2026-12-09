import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readZip, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("notes sharing (D-061)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const api = (s: Session, method: string, p: string, body?: object) => h.call(method, `/notes${p}`, body, s.access_token);
  const idOf = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  async function setupWorld() {
    const [a, b, c, d] = await Promise.all(["alice", "bob", "carol", "dave"].map((n) => h.login(n)));
    const coll = uid(), folder = uid(), note = uid();
    await api(a!, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    await api(a!, "POST", "/nodes", { id: folder, collection_id: coll, parent_id: null, kind: "folder", title: "F", position: "a0" });
    await api(a!, "POST", "/nodes", { id: note, collection_id: coll, parent_id: folder, kind: "note", title: "N", position: "a0" });
    return { a: a!, b: b!, c: c!, d: d!, coll, folder, note, ids: { b: await idOf(b!), c: await idOf(c!), d: await idOf(d!), a: await idOf(a!) } };
  }
  const put = (s: Session, path: string, role: string) => api(s, "PUT", path, { role });
  const upload = (s: Session, note: string) => h.raw("POST", `/notes/nodes/${note}/files?name=x.bin`, s.access_token, Buffer.from("x"));

  it("lets only the owner manage members, and members see who is in", async () => {
    const w = await setupWorld();
    expect((await put(w.a, `/collections/${w.coll}/members/${w.ids.b}`, "editor")).status).toBe(204);
    expect((await put(w.a, `/collections/${w.coll}/members/${w.ids.c}`, "viewer")).status).toBe(204);
    const list = (await api(w.b, "GET", `/collections/${w.coll}/members`)).body;
    expect(list.map((m: any) => [m.display_name, m.role])).toEqual([["alice", "owner"], ["bob", "editor"], ["carol", "viewer"]]);
    // an editor and a viewer cannot invite, change or remove
    expect((await put(w.b, `/collections/${w.coll}/members/${w.ids.d}`, "viewer")).status).toBe(403);
    expect((await put(w.c, `/collections/${w.coll}/members/${w.ids.c}`, "editor")).status).toBe(403);
    expect((await api(w.b, "DELETE", `/collections/${w.coll}/members/${w.ids.c}`)).status).toBe(403);
    // a stranger learns nothing
    expect((await api(w.d, "GET", `/collections/${w.coll}/members`)).status).toBe(404);
    expect((await put(w.d, `/collections/${w.coll}/members/${w.ids.d}`, "editor")).status).toBe(404);
    // the owner stays the owner
    expect((await put(w.a, `/collections/${w.coll}/members/${w.ids.a}`, "viewer")).status).toBe(409);
    expect((await api(w.a, "DELETE", `/collections/${w.coll}/members/${w.ids.a}`)).status).toBe(409);
    expect((await api(w.a, "POST", `/collections/${w.coll}/members/${w.ids.b}`, { role: "owner" })).status).toBeGreaterThanOrEqual(400);
    expect((await put(w.a, `/collections/${w.coll}/members/${w.ids.b}`, "owner")).status).toBe(400);
  });

  it("gives members what their role allows in the tree, and takes it back on removal or leaving", async () => {
    const w = await setupWorld();
    await put(w.a, `/collections/${w.coll}/members/${w.ids.b}`, "editor");
    await put(w.a, `/collections/${w.coll}/members/${w.ids.c}`, "viewer");
    expect((await api(w.b, "PATCH", `/nodes/${w.note}`, { title: "by bob" })).status).toBe(204);
    expect((await api(w.c, "PATCH", `/nodes/${w.note}`, { title: "by carol" })).status).toBe(403);
    expect((await api(w.c, "GET", "/tree")).body.collections[0].role).toBe("viewer");
    await put(w.a, `/collections/${w.coll}/members/${w.ids.c}`, "editor"); // role change
    expect((await api(w.c, "PATCH", `/nodes/${w.note}`, { title: "now ok" })).status).toBe(204);
    expect((await api(w.a, "DELETE", `/collections/${w.coll}/members/${w.ids.b}`)).status).toBe(204);
    expect((await api(w.b, "GET", "/tree")).body.collections).toEqual([]);
    expect((await api(w.b, "PATCH", `/nodes/${w.note}`, { title: "x" })).status).toBe(404);
    expect((await api(w.c, "DELETE", `/collections/${w.coll}/members/${w.ids.c}`)).status).toBe(204); // leaving
    expect((await api(w.c, "GET", `/collections/${w.coll}/members`)).status).toBe(404);
    expect((await api(w.a, "DELETE", `/collections/${w.coll}/members/${w.ids.c}`)).status).toBe(404); // not a member any more
  });

  it("refuses unknown and blocked users and a trashed collection", async () => {
    const w = await setupWorld();
    expect((await put(w.a, `/collections/${w.coll}/members/${uid()}`, "viewer")).status).toBe(404);
    await h.pool.query("update users set status = 'blocked' where id = $1", [w.ids.d]);
    expect((await put(w.a, `/collections/${w.coll}/members/${w.ids.d}`, "viewer")).status).toBe(404);
    await api(w.a, "DELETE", `/collections/${w.coll}`);
    expect((await put(w.a, `/collections/${w.coll}/members/${w.ids.b}`, "viewer")).status).toBe(409);
  });

  it("shares a single note: read or edit its content, never the tree around it", async () => {
    const w = await setupWorld();
    expect((await put(w.a, `/nodes/${w.note}/shares/${w.ids.c}`, "viewer")).status).toBe(204);
    expect((await put(w.a, `/nodes/${w.note}/shares/${w.ids.d}`, "editor")).status).toBe(204);
    const fileId = (await upload(w.a, w.note)).json().id;
    // viewer reads and cannot upload; editor does both
    expect((await h.raw("GET", `/notes/files/${fileId}`, w.c.access_token)).statusCode).toBe(200);
    expect((await upload(w.c, w.note)).statusCode).toBe(403);
    expect((await upload(w.d, w.note)).statusCode).toBe(201);
    // the tree stays closed for both
    for (const s of [w.c, w.d]) {
      expect((await api(s, "PATCH", `/nodes/${w.note}`, { title: "x" })).status).toBe(403);
      expect((await api(s, "DELETE", `/nodes/${w.note}`)).status).toBe(403);
      expect((await api(s, "GET", `/nodes/${w.note}/shares`)).status).toBe(403);
      expect((await put(s, `/nodes/${w.note}/shares/${w.ids.b}`, "viewer")).status).toBe(403);
      expect((await api(s, "POST", "/nodes", { id: uid(), collection_id: w.coll, parent_id: null, kind: "note", title: "x", position: "a1" })).status).toBe(404);
    }
    // the folder above the note stays invisible
    expect((await put(w.a, `/nodes/${w.folder}/shares/${w.ids.b}`, "viewer")).status).toBe(409);
    expect((await h.raw("GET", `/notes/files/${fileId}`, w.b.access_token)).statusCode).toBe(404);
  });

  it("lets collection editors share a note, lists shares, and the sharee may drop theirs", async () => {
    const w = await setupWorld();
    await put(w.a, `/collections/${w.coll}/members/${w.ids.b}`, "editor");
    expect((await put(w.b, `/nodes/${w.note}/shares/${w.ids.c}`, "viewer")).status).toBe(204);
    expect((await api(w.a, "GET", `/nodes/${w.note}/shares`)).body.map((x: any) => [x.display_name, x.role])).toEqual([["carol", "viewer"]]);
    expect((await put(w.b, `/nodes/${w.note}/shares/${w.ids.c}`, "editor")).status).toBe(204); // role change
    expect((await put(w.b, `/nodes/${w.note}/shares/${w.ids.a}`, "viewer")).status).toBe(409); // already a member
    expect((await api(w.d, "DELETE", `/nodes/${w.note}/shares/${w.ids.c}`)).status).toBe(404); // stranger
    expect((await api(w.c, "DELETE", `/nodes/${w.note}/shares/${w.ids.c}`)).status).toBe(204); // drops their own
    expect((await upload(w.c, w.note)).statusCode).toBe(404);
    expect((await api(w.c, "DELETE", `/nodes/${w.note}/shares/${w.ids.c}`)).status).toBe(404);
  });

  it("takes the higher of membership and share, and refuses to share a trashed note", async () => {
    const w = await setupWorld();
    await put(w.a, `/nodes/${w.note}/shares/${w.ids.c}`, "editor");
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [w.coll, w.ids.c]); // later made a viewer of the collection
    expect((await upload(w.c, w.note)).statusCode).toBe(201); // the share still wins
    expect((await api(w.c, "PATCH", `/nodes/${w.note}`, { title: "x" })).status).toBe(403); // the tree follows the membership
    await api(w.a, "DELETE", `/nodes/${w.note}`);
    expect((await put(w.a, `/nodes/${w.note}/shares/${w.ids.d}`, "viewer")).status).toBe(409);
    expect((await upload(w.c, w.note)).statusCode).toBe(409);
  });

  it("shows a single shared note in the tree, search and export of the sharee only, and hides it when trashed", async () => {
    const w = await setupWorld();
    await h.pool.query("insert into note_docs (note_id, state, text) values ($1, $2, 'tajny obsah')", [w.note, Buffer.alloc(1)]);
    expect((await api(w.c, "GET", "/search?q=tajny")).body).toEqual([]);
    await put(w.a, `/nodes/${w.note}/shares/${w.ids.c}`, "viewer");
    const tree = (await api(w.c, "GET", "/tree")).body;
    expect(tree.collections).toEqual([]);
    expect(tree.nodes).toEqual([]); // not the folder above, not the siblings
    expect(tree.shared).toMatchObject([{ id: w.note, title: "N", role: "viewer", shared_by: "alice" }]);
    expect(JSON.stringify(tree)).not.toContain(w.coll);
    expect((await api(w.c, "GET", "/search?q=tajny")).body.map((r: any) => r.id)).toEqual([w.note]);
    expect((await api(w.d, "GET", "/search?q=tajny")).body).toEqual([]);
    const exp = async (s: Session) => JSON.parse(readZip((await h.raw("GET", "/me/export", s.access_token)).rawPayload)["data.json"]!.toString());
    expect((await exp(w.c)).note_nodes.map((n: any) => [n.title, n.text])).toEqual([["N", "tajny obsah"]]);
    expect((await exp(w.d)).note_nodes).toEqual([]);
    // a member of the collection sees it in the tree, not twice in shared
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [w.coll, w.ids.c]);
    expect((await api(w.c, "GET", "/tree")).body.shared).toEqual([]);
    await h.pool.query("delete from note_members where user_id = $1", [w.ids.c]);
    await api(w.a, "DELETE", `/nodes/${w.folder}`); // trashing the folder above hides the shared note too
    expect((await api(w.c, "GET", "/tree")).body.shared).toEqual([]);
    expect((await api(w.c, "GET", "/search?q=tajny")).body).toEqual([]);
  });
});
