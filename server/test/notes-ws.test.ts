import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { plainText } from "../src/modules/notes/text.js";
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
