import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { expired } from "../src/modules/notes/history.js";
import { plainText, refsOf } from "../src/modules/notes/text.js";
import { setup, uid, url, waitFor, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
let ws: string;
const ORIGIN = "http://localhost:3000"; // PUBLIC_URL of the test config
const open: { destroy(): void }[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("plainText", () => {
  it("joins the blocks of a note, nested ones too, and skips what is not text", () => {
    const doc = new Y.Doc();
    const block = (tag: string, t: string) => { const e = new Y.XmlElement(tag); e.insert(0, [new Y.XmlText(t)]); return e; };
    const item = new Y.XmlElement("listItem"); item.insert(0, [block("paragraph", "druhý")]);
    const list = new Y.XmlElement("bulletList"); list.insert(0, [item]);
    doc.getXmlFragment("default").insert(0, [block("heading", "První"), list, new Y.XmlElement("horizontalRule")]);
    expect(plainText(doc)).toBe("První\ndruhý");
  });
});

describe("refsOf", () => {
  it("finds links and mentions at any depth, ignores what is not an id, and counts each once", () => {
    const doc = new Y.Doc(), a = "11111111-1111-4111-8111-111111111111", u = "22222222-2222-4222-8222-222222222222";
    const el = (tag: string, attrs: Record<string, string>) => { const e = new Y.XmlElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
    const inner = new Y.XmlElement("paragraph"); inner.insert(0, [el("noteLink", { noteId: a }), el("noteLink", { noteId: a.toUpperCase() }), el("mention", { userId: u }), el("noteLink", { noteId: "../x" })]);
    const box = new Y.XmlElement("callout"); box.insert(0, [inner]);
    doc.getXmlFragment("default").insert(0, [box, el("mention", { userId: 5 as never })]);
    expect(refsOf(doc)).toEqual({ notes: [a], users: [u], tasks: [] });
  });
});

describe("version retention", () => {
  const now = new Date("2026-12-09T12:00:00Z"), ago = (h: number) => new Date(now.getTime() - h * 3600_000);
  it("keeps all of the last day, the newest of each day for a month, of each week for a year, and nothing older", () => {
    const vs = [
      { id: "a", at: ago(1) }, { id: "b", at: ago(2) }, // both kept: under a day
      { id: "c", at: ago(30) }, { id: "d", at: ago(32) }, // same day: the newest stays
      { id: "e", at: ago(24 * 40) }, { id: "f", at: ago(24 * 41) }, // same week
      { id: "g", at: ago(24 * 400) },
    ];
    expect(expired(vs, now).sort()).toEqual(["d", "f", "g"]);
  });
});

describe.skipIf(!url)("note WebSocket", () => {
  beforeAll(async () => { h = await setup(); ws = `${(await h.listen()).replace("http", "ws")}/notes/ws`; });
  beforeEach(() => h.reset());
  afterEach(() => open.splice(0).forEach((x) => x.destroy()));
  afterAll(() => h.close());

  const api = (s: Session, method: string, path: string, body?: object) => h.call(method, `/notes${path}`, body, s.access_token);
  /** a note in a fresh collection of `s` */
  async function note(s: Session, kind: "note" | "folder" = "note") {
    const collection = uid(), id = uid();
    await api(s, "POST", "/collections", { id: collection, name: "C", position: "a0" });
    await api(s, "POST", "/nodes", { id, collection_id: collection, kind, title: "N", position: "a0" });
    return { id, collection };
  }
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  async function client(s: Session, name: string) {
    const state = { synced: false, denied: false, closed: 0 };
    class Authed extends WebSocket {
      constructor(u: string) { super(u, { headers: { authorization: `Bearer ${s.access_token}`, origin: ORIGIN } } as any); }
    }
    const socket = new HocuspocusProviderWebsocket({ url: ws, WebSocketPolyfill: Authed, maxAttempts: 1 });
    const provider = new HocuspocusProvider({
      websocketProvider: socket, name,
      onSynced: () => { state.synced = true; },
      onAuthenticationFailed: () => { state.denied = true; },
      onClose: ({ event }) => { state.closed = event.code; },
    });
    provider.attach();
    open.push(provider, socket);
    return { provider, state, text: () => provider.document.getText("t") };
  }
  const stored = async (id: string) => (await h.pool.query("select text, length(state) as n from note_docs where note_id = $1", [id])).rows[0];
  /** true when the upgrade itself is accepted */
  const upgrade = (headers: Record<string, string>) => new Promise<boolean>((done) => {
    const s = new WebSocket(ws, { headers } as any);
    s.onopen = () => { s.close(); done(true); };
    s.onerror = () => done(false);
  });

  it("merges the edits of two clients", async () => {
    const s = await h.login("alice");
    const { id } = await note(s);
    const a = await client(s, id), b = await client(s, id);
    await waitFor(() => a.state.synced && b.state.synced);
    a.text().insert(0, "ahoj ");
    b.text().insert(0, "svete ");
    await waitFor(() => a.text().toString() === b.text().toString() && a.text().length === 11);
  });

  it("keeps the note: stored when the last client leaves, loaded again, plain text ready for search", async () => {
    const s = await h.login("alice");
    const { id } = await note(s);
    const a = await client(s, id);
    await waitFor(() => a.state.synced);
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText("Ahoj světe")]);
    a.provider.document.getXmlFragment("default").insert(0, [p]);
    await sleep(100); // the update must reach the server before the socket closes
    a.provider.destroy();
    await waitFor(async () => (await stored(id))?.text === "Ahoj světe");
    // swap the stored state: a client that sees the swapped text was served from the database, not from server memory
    const other = new Y.Doc(), q = new Y.XmlElement("paragraph");
    q.insert(0, [new Y.XmlText("z databáze")]);
    other.getXmlFragment("default").insert(0, [q]);
    await h.pool.query("update note_docs set state = $2 where note_id = $1", [id, Buffer.from(Y.encodeStateAsUpdate(other))]);
    const b = await client(s, id);
    await waitFor(() => b.state.synced && b.provider.document.getXmlFragment("default").length === 1);
    expect(plainText(b.provider.document)).toBe("z databáze");
  });

  it("stores the property values of the document, only those that fit a definition of the collection", async () => {
    const s = await h.login("alice");
    const { id, collection } = await note(s);
    const def = uid();
    await api(s, "POST", `/collections/${collection}/properties`, { id: def, name: "Stav", type: "select", options: [{ name: "open" }], position: "a0" });
    const a = await client(s, id);
    await waitFor(() => a.state.synced);
    const m = a.provider.document.getMap("props");
    m.set(def, "open"); m.set("rogue", "x");
    await sleep(100);
    a.provider.destroy();
    await waitFor(async () => (await h.pool.query("select props from note_docs where note_id = $1", [id])).rows[0]?.props?.[def] === "open");
    expect((await h.pool.query("select props from note_docs where note_id = $1", [id])).rows[0].props).toEqual({ [def]: "open" });
  });

  it("keeps links and mentions of a note: backlinks only for who may read the source, a mention list for the mentioned", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob"), carol = await h.login("carol");
    const target = await note(alice), source = await note(alice);
    const link = new Y.XmlElement("noteLink"); link.setAttribute("noteId", target.id);
    const men = new Y.XmlElement("mention"); men.setAttribute("userId", await meId(bob));
    const p = new Y.XmlElement("paragraph"); p.insert(0, [link, men]);
    const a = await client(alice, source.id);
    await waitFor(() => a.state.synced);
    a.provider.document.getXmlFragment("default").insert(0, [p]);
    await sleep(100);
    a.provider.destroy();
    await waitFor(async () => (await h.pool.query("select 1 from note_refs where from_note = $1", [source.id])).rowCount === 2);
    const back = async (s: Session) => (await api(s, "GET", `/nodes/${target.id}/info`)).body?.backlinks;
    // alice reads both notes; the source is not shared with bob, so he cannot learn that it links anywhere
    expect(await back(alice)).toEqual([{ id: source.id, title: "N" }]);
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [target.collection, await meId(bob)]);
    expect(await back(bob)).toEqual([]);
    expect((await api(bob, "GET", "/mentions")).body).toEqual([]); // mentioned, but cannot read the note
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [source.collection, await meId(bob)]);
    expect(await back(bob)).toEqual([{ id: source.id, title: "N" }]);
    expect((await api(bob, "GET", "/mentions")).body.map((x: any) => x.id)).toEqual([source.id]);
    expect((await api(carol, "GET", "/mentions")).body).toEqual([]);
    // removing the link from the text removes the backlink; a trashed source no longer counts
    await h.pool.query("update note_nodes set deleted_at = now() where id = $1", [source.id]);
    expect(await back(alice)).toEqual([]);
  });

  it("tells a reader of the note whether the tasks made from its lines are done, and nothing else about them", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob"), eve = await h.login("eve");
    const { id, collection } = await note(alice);
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [collection, await meId(bob)]);
    const now = Date.now(), hl = (o: number) => `${now + o}.0000.aaaa`, F = (v: unknown, o: number) => ({ v, hlc: hl(o) });
    const list = uid(), made = uid(), other = uid();
    const push = (changes: object[]) => h.call("POST", "/sync/push", { device_id: alice.device_id, changes }, alice.access_token);
    await push([{ change_id: uid(), entity: "list", id: list, list_id: list, fields: { name: F("L", 0), position: F("a0", 0) } },
      ...[made, other].map((t) => ({ change_id: uid(), entity: "task", id: t, list_id: list, fields: { title: F("secret title", 1), position: F("a0", 1) } }))]);
    const ref = new Y.XmlElement("taskRef"); ref.setAttribute("taskId", made);
    const p = new Y.XmlElement("paragraph"); p.insert(0, [ref]);
    const a = await client(alice, id);
    await waitFor(() => a.state.synced);
    a.provider.document.getXmlFragment("default").insert(0, [p]);
    await sleep(100);
    a.provider.destroy();
    await waitFor(async () => (await h.pool.query("select 1 from note_refs where from_note = $1 and kind = 'task'", [id])).rowCount === 1);
    expect((await api(bob, "GET", `/nodes/${id}/tasks`)).body).toEqual([{ task_id: made, done: false, deleted: false }]); // bob has no access to the list
    await push([{ change_id: uid(), entity: "task", id: made, list_id: list, fields: { completed_at: F(new Date().toISOString(), 5) } }]);
    expect((await api(bob, "GET", `/nodes/${id}/tasks`)).body).toEqual([{ task_id: made, done: true, deleted: false }]);
    expect((await api(eve, "GET", `/nodes/${id}/tasks`)).status).toBe(404);

    // eve writes the id of alice's task into her own note: she learns nothing about it, even with alice added as an editor
    const own = await note(eve);
    await h.pool.query("insert into note_members values ($1, $2, 'editor')", [own.collection, await meId(alice)]);
    const foreign = new Y.XmlElement("taskRef"); foreign.setAttribute("taskId", other);
    const fp = new Y.XmlElement("paragraph"); fp.insert(0, [foreign]);
    const e = await client(eve, own.id);
    await waitFor(() => e.state.synced);
    e.provider.document.getXmlFragment("default").insert(0, [fp]);
    await sleep(100);
    e.provider.destroy();
    await waitFor(async () => (await h.pool.query("select 1 from note_refs where from_note = $1 and kind = 'task'", [own.id])).rowCount === 1);
    expect((await api(eve, "GET", `/nodes/${own.id}/tasks`)).body).toEqual([]);
    // the reference alice added stops counting once she leaves the list
    await h.pool.query("update list_members set deleted_at = now() where list_id = $1", [list]);
    expect((await api(bob, "GET", `/nodes/${id}/tasks`)).body).toEqual([]);
  });

  it("snapshots the document while it is edited, lists and previews versions, and restores one into the live note", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob"), eve = await h.login("eve");
    const { id, collection } = await note(alice);
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [collection, await meId(bob)]);
    const para = (txt: string) => { const p = new Y.XmlElement("paragraph"); p.insert(0, [new Y.XmlText(txt)]); return p; };
    const a = await client(alice, id);
    await waitFor(() => a.state.synced);
    a.provider.document.getXmlFragment("default").insert(0, [para("první")]);
    await sleep(100);
    a.provider.destroy();
    await waitFor(async () => (await h.pool.query("select 1 from note_versions where note_id = $1", [id])).rowCount === 1);
    // a second edit within ten minutes is no new automatic snapshot, a manual one always is
    const again = await client(alice, id);
    await waitFor(() => again.state.synced);
    again.provider.document.getXmlFragment("default").insert(1, [para("druhý")]);
    await sleep(100);
    again.provider.destroy();
    await waitFor(async () => (await stored(id))?.text === "první\ndruhý");
    expect((await h.pool.query("select 1 from note_versions where note_id = $1", [id])).rowCount).toBe(1);
    expect((await api(alice, "POST", `/nodes/${id}/versions`)).status).toBe(201);
    expect((await api(bob, "POST", `/nodes/${id}/versions`)).status).toBe(403);
    // history may hold what was removed before the note was shared, so a viewer gets none of it
    expect((await api(bob, "GET", `/nodes/${id}/versions`)).status).toBe(403);
    const list = (await api(alice, "GET", `/nodes/${id}/versions`)).body;
    expect(list.map((v: any) => [v.reason, v.created_by])).toEqual([["manual", "alice"], ["auto", null]]);
    expect((await api(eve, "GET", `/nodes/${id}/versions`)).status).toBe(404);
    const first = list[1].id;
    expect((await api(bob, "GET", `/versions/${first}`)).status).toBe(403);
    const preview = (await api(alice, "GET", `/versions/${first}`)).body.doc;
    expect(JSON.stringify(preview)).toContain("první");
    expect(JSON.stringify(preview)).not.toContain("druhý");
    expect((await api(eve, "GET", `/versions/${first}`)).status).toBe(404);
    // a viewer cannot restore; the editor can, and a client that is connected sees the old text
    expect((await api(bob, "POST", `/versions/${first}/restore`)).status).toBe(403);
    const watcher = await client(alice, id);
    await waitFor(() => watcher.state.synced && watcher.provider.document.getXmlFragment("default").length === 2);
    expect((await api(alice, "POST", `/versions/${first}/restore`)).status).toBe(204);
    await waitFor(() => plainText(watcher.provider.document) === "první");
    const after = (await api(alice, "GET", `/nodes/${id}/versions`)).body;
    expect(after[0].reason).toBe("restore");
    // the state that was replaced is itself a version, with the second paragraph in it
    const replaced = (await api(alice, "GET", `/versions/${after[0].id}`)).body.doc;
    expect(JSON.stringify(replaced)).toContain("druhý");
  });

  it("lets a viewer read and ignores what a viewer writes", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob");
    const { id, collection } = await note(alice);
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [collection, await meId(bob)]); // sharing arrives in stage 2
    const owner = await client(alice, id), viewer = await client(bob, id);
    await waitFor(() => owner.state.synced && viewer.state.synced);
    owner.text().insert(0, "od vlastníka");
    await waitFor(() => viewer.text().toString() === "od vlastníka");
    viewer.text().insert(0, "pozměněno ");
    await sleep(300);
    expect(owner.text().toString()).toBe("od vlastníka");
    await h.pool.query("update note_members set role = 'editor' where user_id = $1", [await meId(bob)]);
    const editor = await client(bob, id);
    await waitFor(() => editor.state.synced);
    editor.text().insert(0, "upraveno ");
    await waitFor(() => owner.text().toString() === "upraveno od vlastníka");
  });

  it("disconnects a sharee when the share is removed or changed, and the owner when the note is trashed", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob");
    const { id } = await note(alice), bobId = await meId(bob);
    await api(alice, "PUT", `/nodes/${id}/shares/${bobId}`, { role: "editor" });
    const owner = await client(alice, id), sharee = await client(bob, id);
    await waitFor(() => owner.state.synced && sharee.state.synced);
    // editor to viewer: the connection must be re-made so that it becomes read-only
    await api(alice, "PUT", `/nodes/${id}/shares/${bobId}`, { role: "viewer" });
    await waitFor(() => sharee.state.closed !== 0);
    expect(owner.state.closed).toBe(0);
    const again = await client(bob, id);
    await waitFor(() => again.state.synced);
    again.text().insert(0, "ignored");
    await sleep(300);
    expect(owner.text().toString()).toBe("");
    // removal
    await api(alice, "DELETE", `/nodes/${id}/shares/${bobId}`);
    await waitFor(() => again.state.closed !== 0);
    const denied = await client(bob, id);
    await waitFor(() => denied.state.denied);
    // the note goes to the trash: even the owner is cut off
    await api(alice, "DELETE", `/nodes/${id}`);
    await waitFor(() => owner.state.closed !== 0);
  });

  it("disconnects a removed collection member", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob");
    const { id, collection } = await note(alice), bobId = await meId(bob);
    await api(alice, "PUT", `/collections/${collection}/members/${bobId}`, { role: "editor" });
    const member = await client(bob, id);
    await waitFor(() => member.state.synced);
    await api(alice, "DELETE", `/collections/${collection}/members/${bobId}`);
    await waitFor(() => member.state.closed !== 0);
  });

  it("refuses strangers, folders, trashed notes, unknown ids and made-up names", async () => {
    const alice = await h.login("alice"), bob = await h.login("bob");
    const { id } = await note(alice), folder = await note(alice, "folder"), gone = await note(alice);
    await api(alice, "DELETE", `/nodes/${gone.id}`);
    for (const [who, name] of [[bob, id], [alice, folder.id], [alice, gone.id], [alice, uid()], [alice, `${await meId(alice)}.n`], [alice, "x"]] as const) {
      const c = await client(who, name);
      await waitFor(() => c.state.denied);
      expect(c.state.synced).toBe(false);
    }
    expect(await stored(id)).toBeUndefined();
  });

  it("rejects a missing session and a foreign origin", async () => {
    const s = await h.login("alice");
    const authorization = `Bearer ${s.access_token}`;
    const cookie = `remio_at=${s.access_token}`;
    expect(await upgrade({ origin: ORIGIN, cookie })).toBe(true);
    expect(await upgrade({ origin: ORIGIN })).toBe(false);
    expect(await upgrade({ origin: "https://evil.example", cookie })).toBe(false);
    expect(await upgrade({ cookie })).toBe(false);
    expect(await upgrade({ authorization })).toBe(true); // native clients send no Origin
  });

  it("closes the socket on logout", async () => {
    const s = await h.login("alice");
    const { id } = await note(s);
    const a = await client(s, id);
    await waitFor(() => a.state.synced);
    await h.call("POST", "/auth/logout", {}, s.access_token);
    await waitFor(() => a.state.closed !== 0);
  });
});
