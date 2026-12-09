import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { logUrl } from "../src/app.js";
import { setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("public note links (D-061)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(async () => { await h.reset(); await h.pool.query("delete from app_settings"); });
  afterAll(() => h.close());

  const api = (s: Session, method: string, p: string, body?: object) => h.call(method, `/notes${p}`, body, s.access_token);
  const pub = (p: string, cookie?: string, method: any = "GET", payload?: object) =>
    h.app.inject({ method, url: `/api/v1/public/notes${p}`, payload: payload as any, headers: cookie ? { cookie } : {} });
  const idOf = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;

  async function world() {
    const [a, b, c] = await Promise.all(["alice", "bob", "carol"].map((n) => h.login(n)));
    const coll = uid(), folder = uid(), note = uid(), inner = uid(), other = uid(), outside = uid();
    await api(a!, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    const mk = (id: string, parent: string | null, kind: string, title: string, pos = "a0") => api(a!, "POST", "/nodes", { id, collection_id: coll, parent_id: parent, kind, title, position: pos });
    await mk(folder, null, "folder", "F");
    await mk(note, folder, "note", "N", "a0");
    await mk(inner, folder, "folder", "Inner", "a1");
    await mk(other, inner, "note", "Deep", "a0");
    await mk(outside, null, "note", "Outside", "a1");
    for (const [id, text] of [[note, "tajny obsah"], [other, "hluboko"], [outside, "mimo"]] as const) {
      const y = new Y.Doc(), p = new Y.XmlElement("paragraph");
      p.insert(0, [new Y.XmlText(text)]);
      y.getXmlFragment("default").insert(0, [p]);
      await h.pool.query("insert into note_docs (note_id, state, text) values ($1, $2, $3)", [id, Buffer.from(Y.encodeStateAsUpdate(y)), text]);
    }
    return { a: a!, b: b!, c: c!, coll, folder, note, inner, other, outside };
  }
  const link = async (s: Session, node: string, body: object = {}) => (await api(s, "POST", `/nodes/${node}/links`, body));

  it("creates a link that shows the note read-only to anyone, and keeps only the hash", async () => {
    const w = await world();
    const r = await link(w.a, w.note);
    expect(r.status).toBe(201);
    expect(r.body.token).toMatch(/^[\w-]{43}$/);
    expect(r.body.path).toBe(`/p/${r.body.token}`);
    const res = await pub(`/${r.body.token}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-robots-tag"]).toContain("noindex");
    expect(res.json()).toMatchObject({ kind: "note", id: w.note, title: "N", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "tajny obsah" }] }] } });
    const { rows } = await h.pool.query("select token_hash from note_links");
    expect(rows[0].token_hash).not.toContain(r.body.token);
    expect(JSON.stringify((await api(w.a, "GET", `/nodes/${w.note}/links`)).body)).not.toContain(r.body.token);
  });

  it("answers one identical 404 for unknown, malformed, revoked, expired, disabled and trashed", async () => {
    const w = await world();
    const live = (await link(w.a, w.note)).body;
    const revoked = (await link(w.a, w.note)).body;
    const expired = (await link(w.a, w.note, { expires_at: new Date(Date.now() + 60_000).toISOString() })).body;
    const inTrash = (await link(w.a, w.other)).body;
    await api(w.a, "DELETE", `/links/${revoked.id}`);
    await h.pool.query("update note_links set expires_at = now() - interval '1 second' where id = $1", [expired.id]);
    await api(w.a, "DELETE", `/nodes/${w.inner}`); // trashes the folder above `other`
    const bodies = new Set<string>();
    expect((await pub(`/${"a".repeat(200)}`)).statusCode).toBe(404); // too long even for the router
    for (const t of ["x", "A".repeat(43), revoked.token, expired.token, inTrash.token]) {
      const r = await pub(`/${t}`);
      expect(r.statusCode).toBe(404);
      bodies.add(r.body);
    }
    expect(bodies.size).toBe(1);
    expect((await pub(`/${live.token}`)).statusCode).toBe(200);
  });

  it("lets only an admin flip the switch; off means every address 404s and new links are refused, on brings them back", async () => {
    const w = await world(); // alice logged in first of all users is admin
    const live = (await link(w.a, w.note)).body;
    expect((await h.call("PUT", "/admin/note-links/enabled", { enabled: false }, w.b.access_token)).status).toBe(403);
    expect((await h.call("PUT", "/admin/note-links/enabled", { enabled: false }, w.a.access_token)).status).toBe(200);
    expect((await pub(`/${live.token}`)).statusCode).toBe(404);
    expect((await link(w.a, w.note)).status).toBe(409);
    await h.call("PUT", "/admin/note-links/enabled", { enabled: true }, w.a.access_token);
    expect((await pub(`/${live.token}`)).statusCode).toBe(200);
    const list = (await h.call("GET", "/admin/note-links", undefined, w.a.access_token)).body;
    expect(list.enabled).toBe(true);
    expect(list.links.map((l: any) => [l.title, l.created_by, l.has_password])).toEqual([["N", "alice", false]]);
    expect((await h.call("GET", "/admin/note-links", undefined, w.b.access_token)).status).toBe(403);
  });

  it("protects with a password: 401 without, 403 for a wrong one, cookie after the right one, valid for that link only", async () => {
    const w = await world();
    expect((await link(w.a, w.note, { password: "short" })).status).toBe(400);
    const a = (await link(w.a, w.note, { password: "correct horse" })).body, b = (await link(w.a, w.outside, { password: "correct horse" })).body;
    expect(a.has_password).toBe(true);
    expect((await pub(`/${a.token}`)).statusCode).toBe(401);
    expect((await pub(`/${a.token}/nodes/${w.note}`)).statusCode).toBe(401);
    expect((await pub(`/${a.token}/unlock`, undefined, "POST", { password: "wrong password" })).statusCode).toBe(403);
    const ok = await pub(`/${a.token}/unlock`, undefined, "POST", { password: "correct horse" });
    expect(ok.statusCode).toBe(204);
    const set = String(ok.headers["set-cookie"]);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Strict/);
    const c = set.split(";")[0]!;
    expect((await pub(`/${a.token}`, c)).statusCode).toBe(200);
    expect((await pub(`/${b.token}`, c)).statusCode).toBe(401); // the cookie belongs to the first link
    expect((await pub(`/${a.token}`, c.slice(0, -2) + "xx")).statusCode).toBe(401); // tampered
    // the password is never stored or returned in the clear
    expect((await h.pool.query("select password_hash from note_links where id = $1", [a.id])).rows[0].password_hash).not.toContain("correct");
    // a made-up token cannot be told from a revoked one even at unlock
    expect((await pub(`/${"B".repeat(43)}/unlock`, undefined, "POST", { password: "whatever1" })).statusCode).toBe(404);
  });

  it("limits password guesses per address", async () => {
    const h2 = await setup({ config: { AUTH_RATE_LIMIT_MAX: 3 } });
    try {
      const w = await h2.login("zed");
      const id = uid(), n = uid();
      await h2.call("POST", "/notes/collections", { id, name: "C", position: "a0" }, w.access_token);
      await h2.call("POST", "/notes/nodes", { id: n, collection_id: id, parent_id: null, kind: "note", title: "N", position: "a0" }, w.access_token);
      const t = (await h2.call("POST", `/notes/nodes/${n}/links`, { password: "correct horse" }, w.access_token)).body.token;
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push((await h2.app.inject({ method: "POST", url: `/api/v1/public/notes/${t}/unlock`, payload: { password: "nope nope 1" } })).statusCode);
      expect(codes).toEqual([403, 403, 403, 429, 429]);
    } finally { await h2.close(); }
  });

  it("keeps a folder link inside its subtree: no siblings, no parents, no files from outside", async () => {
    const w = await world();
    const f = (await link(w.a, w.inner)).body; // folder "Inner", holds only `other`
    const top = (await pub(`/${f.token}`)).json();
    expect(top).toMatchObject({ kind: "folder", id: w.inner, title: "Inner" });
    expect(top.nodes.map((n: any) => n.id)).toEqual([w.other]);
    expect((await pub(`/${f.token}/nodes/${w.other}`)).json().doc.content[0].content[0].text).toBe("hluboko");
    for (const id of [w.note, w.outside, w.folder, w.inner, uid()]) expect((await pub(`/${f.token}/nodes/${id}`)).statusCode).toBe(404); // folder itself is no note
    // a link to the parent folder reaches the child folder too
    const p = (await link(w.a, w.folder)).body;
    expect((await pub(`/${p.token}`)).json().nodes.map((n: any) => n.id).sort()).toEqual([w.inner, w.note, w.other].sort());
    // a note link does not open its neighbours
    const n = (await link(w.a, w.note)).body;
    expect((await pub(`/${n.token}/nodes/${w.other}`)).statusCode).toBe(404);
    expect((await pub(`/${n.token}/nodes/${w.note}`)).statusCode).toBe(200);
    // trashing a note inside hides it from the folder link
    await api(w.a, "DELETE", `/nodes/${w.other}`);
    expect((await pub(`/${f.token}`)).json().nodes).toEqual([]);
    expect((await pub(`/${f.token}/nodes/${w.other}`)).statusCode).toBe(404);
  });

  it("serves files only through a link that reaches their note, sandboxed and uncached", async () => {
    const w = await world();
    const up = async (note: string, name: string, bytes: Buffer) => (await h.raw("POST", `/notes/nodes/${note}/files?name=${name}`, w.a.access_token, bytes)).json();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const img = await up(w.note, "a.png", png), txt = await up(w.note, "b.txt", Buffer.from("hello")), foreign = await up(w.outside, "c.png", png);
    const l = (await link(w.a, w.note)).body;
    const r = await pub(`/${l.token}/files/${img.id}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("image/png");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["content-security-policy"]).toContain("sandbox");
    const d = await pub(`/${l.token}/files/${txt.id}`);
    expect(d.headers["content-type"]).toBe("application/octet-stream");
    expect(String(d.headers["content-disposition"])).toContain("attachment");
    expect((await pub(`/${l.token}/files/${foreign.id}`)).statusCode).toBe(404);
    expect((await pub(`/${l.token}/files/${uid()}`)).statusCode).toBe(404);
    expect((await pub(`/${l.token}`)).json().files.map((f: any) => f.name).sort()).toEqual(["a.png", "b.txt"]);
    await api(w.a, "DELETE", `/links/${l.id}`);
    expect((await pub(`/${l.token}/files/${img.id}`)).statusCode).toBe(404);
  });

  it("decides who may create, list and revoke: owner and editor yes, viewer, sharee and stranger no", async () => {
    const w = await world();
    const bId = await idOf(w.b), cId = await idOf(w.c);
    await h.call("PUT", `/notes/collections/${w.coll}/members/${bId}`, { role: "editor" }, w.a.access_token);
    await h.call("PUT", `/notes/nodes/${w.note}/shares/${cId}`, { role: "editor" }, w.a.access_token);
    const d = await h.login("dave");
    const own = (await link(w.a, w.note)).body, mine = (await link(w.b, w.note)).body; // editor may create
    expect((await link(w.c, w.note)).status).toBe(403); // a sharee of that single note may not (D-060)
    expect((await api(w.c, "GET", `/nodes/${w.note}/links`)).status).toBe(403);
    expect((await link(d, w.note)).status).toBe(404);
    expect((await api(d, "GET", `/nodes/${w.note}/links`)).status).toBe(404);
    expect((await api(w.b, "GET", `/nodes/${w.note}/links`)).body).toHaveLength(2);
    // an editor revokes his own, not the owner's; the owner revokes any
    expect((await api(w.b, "DELETE", `/links/${own.id}`)).status).toBe(403);
    expect((await api(w.b, "DELETE", `/links/${mine.id}`)).status).toBe(204);
    expect((await api(w.c, "DELETE", `/links/${own.id}`)).status).toBe(403);
    expect((await api(d, "DELETE", `/links/${own.id}`)).status).toBe(404);
    expect((await api(w.a, "DELETE", `/links/${own.id}`)).status).toBe(204);
    expect((await pub(`/${mine.token}`)).statusCode).toBe(404);
    // viewer of a collection cannot create either
    await h.call("PUT", `/notes/collections/${w.coll}/members/${bId}`, { role: "viewer" }, w.a.access_token);
    expect((await link(w.b, w.note)).status).toBe(403);
    // trashed nodes get no new link, expiry in the past is refused
    expect((await link(w.a, w.note, { expires_at: "2020-01-01T00:00:00Z" })).status).toBe(422);
    await api(w.a, "DELETE", `/nodes/${w.outside}`);
    expect((await link(w.a, w.outside)).status).toBe(409);
  });

  it("stops serving when the collection goes to the trash or the author is blocked, and returns when restored", async () => {
    const w = await world();
    const l = (await link(w.a, w.note)).body;
    await api(w.a, "DELETE", `/collections/${w.coll}`);
    expect((await pub(`/${l.token}`)).statusCode).toBe(404);
    await api(w.a, "POST", `/collections/${w.coll}/restore`);
    expect((await pub(`/${l.token}`)).statusCode).toBe(200);
    await h.pool.query("update users set status = 'blocked' where display_name = 'alice'");
    expect((await pub(`/${l.token}`)).statusCode).toBe(404);
  });

  it("keeps tokens out of the logs", () => {
    expect(logUrl("/p/abcDEF_-123?x=1")).toBe("/p/:token");
    expect(logUrl("/api/v1/public/notes/abc-DEF_123/files/9?download")).toBe("/api/v1/public/notes/:token/files/9");
    expect(logUrl("/api/v1/notes/tree")).toBe("/api/v1/notes/tree");
  });

  it("revokes the links of an editor who is removed or made a reader, and of a note moved where its author may not share", async () => {
    const w = await world();
    const bId = await idOf(w.b), cId = await idOf(w.c);
    const put = (id: string, role: string) => h.call("PUT", `/notes/collections/${w.coll}/members/${id}`, { role }, w.a.access_token);
    await put(bId, "editor"); await put(cId, "editor");
    const own = (await link(w.a, w.note)).body, b1 = (await link(w.b, w.note)).body, b2 = (await link(w.b, w.outside)).body, c1 = (await link(w.c, w.outside)).body;
    await put(bId, "viewer"); // demoted: his links stop, the others stay
    for (const t of [b1, b2]) expect((await pub(`/${t.token}`)).statusCode).toBe(404);
    for (const t of [own, c1]) expect((await pub(`/${t.token}`)).statusCode).toBe(200);
    await h.call("DELETE", `/notes/collections/${w.coll}/members/${cId}`, undefined, w.a.access_token); // removed
    expect((await pub(`/${c1.token}`)).statusCode).toBe(404);
    expect((await pub(`/${own.token}`)).statusCode).toBe(200);
    // a note moves into a collection of the owner where dave (author of a link) is no member
    await put(bId, "editor");
    const mine = (await link(w.b, w.note)).body, keep = (await link(w.a, w.note)).body;
    const other = uid();
    await api(w.a, "POST", "/collections", { id: other, name: "O", position: "a1" });
    expect((await api(w.a, "PATCH", `/nodes/${w.note}`, { collection_id: other })).status).toBe(204);
    expect((await pub(`/${mine.token}`)).statusCode).toBe(404);
    expect((await pub(`/${keep.token}`)).statusCode).toBe(200);
  });

  it("locks a password link after too many wrong guesses, whatever the address, and the right one works again after a success elsewhere", async () => {
    const w = await world();
    const l = (await link(w.a, w.note, { password: "correct horse" })).body;
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await pub(`/${l.token}/unlock`, undefined, "POST", { password: `wrong guess ${i}` })).statusCode);
    expect(codes).toEqual([...Array(10).fill(403), 429, 429]);
    expect((await pub(`/${l.token}/unlock`, undefined, "POST", { password: "correct horse" })).statusCode).toBe(429); // even the right one while locked
    const other = (await link(w.a, w.outside, { password: "correct horse" })).body; // another link is not affected
    expect((await pub(`/${other.token}/unlock`, undefined, "POST", { password: "correct horse" })).statusCode).toBe(204);
  });

  it("serves a changed note after it is saved again (the cache follows updated_at)", async () => {
    const w = await world();
    const l = (await link(w.a, w.note)).body;
    const text = async () => (await pub(`/${l.token}`)).json().doc.content[0].content[0].text;
    expect(await text()).toBe("tajny obsah");
    expect(await text()).toBe("tajny obsah");
    const y = new Y.Doc(), p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText("novy obsah")]);
    y.getXmlFragment("default").insert(0, [p]);
    await h.pool.query("update note_docs set state = $2, updated_at = now() + interval '1 second' where note_id = $1", [w.note, Buffer.from(Y.encodeStateAsUpdate(y))]);
    expect(await text()).toBe("novy obsah");
  });
});
