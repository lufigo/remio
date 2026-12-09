import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setup, uid, url, waitFor, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;

describe.skipIf(!url)("notes tree", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const api = (s: Session, method: string, path: string, body?: object) => h.call(method, `/notes${path}`, body, s.access_token);
  async function collection(s: Session, name = "C") {
    const id = uid();
    expect((await api(s, "POST", "/collections", { id, name, position: "a0" })).status).toBe(201);
    return id;
  }
  async function node(s: Session, collection_id: string, kind: "folder" | "note", parent_id: string | null = null, title = kind) {
    const id = uid();
    expect((await api(s, "POST", "/nodes", { id, collection_id, parent_id, kind, title, position: "a0" })).status).toBe(201);
    return id;
  }
  const ids = async (s: Session, path = "/tree") => {
    const t = (await api(s, "GET", path)).body;
    return { collections: t.collections.map((c: any) => c.id).sort(), nodes: t.nodes.map((n: any) => n.id).sort() };
  };

  it("creates collections, nested folders and notes, private to their owner", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await collection(a);
    const outer = await node(a, c, "folder");
    const inner = await node(a, c, "folder", outer);
    const note = await node(a, c, "note", inner);
    expect(await ids(a)).toEqual({ collections: [c], nodes: [outer, inner, note].sort() });
    expect((await api(a, "GET", "/tree")).body.collections[0].role).toBe("owner");
    expect(await ids(b)).toEqual({ collections: [], nodes: [] });
  });

  it("gives a stranger 404 on every operation and changes nothing", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await collection(a), folder = await node(a, c, "folder"), note = await node(a, c, "note", folder);
    const own = await collection(b), mine = await node(b, own, "note");
    const attempts: [string, string, object?][] = [
      ["PATCH", `/collections/${c}`, { name: "x" }], ["DELETE", `/collections/${c}`], ["POST", `/collections/${c}/restore`],
      ["PATCH", `/nodes/${note}`, { title: "x" }], ["DELETE", `/nodes/${note}`], ["POST", `/nodes/${note}/restore`],
      ["POST", "/nodes", { id: uid(), collection_id: c, kind: "note", title: "x", position: "a0" }],
      ["POST", "/nodes", { id: uid(), collection_id: own, parent_id: folder, kind: "note", title: "x", position: "a0" }],
      ["PATCH", `/nodes/${mine}`, { collection_id: c }], ["PATCH", `/nodes/${mine}`, { parent_id: folder }],
    ];
    for (const [method, path, body] of attempts) expect([method, path, (await api(b, method, path, body)).status]).toEqual([method, path, 404]);
    expect((await api(b, "POST", "/collections", { id: c, name: "mine now", position: "a0" })).status).toBe(409);
    expect(await ids(a)).toEqual({ collections: [c], nodes: [folder, note].sort() });
    expect(await ids(b)).toEqual({ collections: [own], nodes: [mine] });
  });

  it("lets a viewer read but not write, and an editor write but not manage the collection", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await collection(a), note = await node(a, c, "note");
    const bob = (await h.call("GET", "/me", undefined, b.access_token)).body.id;
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [c, bob]); // sharing arrives in stage 2
    expect((await ids(b)).nodes).toEqual([note]);
    expect((await api(b, "PATCH", `/nodes/${note}`, { title: "x" })).status).toBe(403);
    expect((await api(b, "DELETE", `/nodes/${note}`)).status).toBe(403);
    await h.pool.query("update note_members set role = 'editor' where user_id = $1", [bob]);
    expect((await api(b, "PATCH", `/nodes/${note}`, { title: "x" })).status).toBe(204);
    expect((await api(b, "DELETE", `/collections/${c}`)).status).toBe(403);
    const own = await collection(b); // an editor cannot carry a shared note off into a private collection
    expect((await api(b, "PATCH", `/nodes/${note}`, { collection_id: own })).status).toBe(403);
  });

  it("moves subtrees, also across collections, and refuses cycles and notes as parents", async () => {
    const a = await h.login("alice");
    const c = await collection(a), d = await collection(a);
    const outer = await node(a, c, "folder"), inner = await node(a, c, "folder", outer);
    const note = await node(a, c, "note", inner), loose = await node(a, c, "note");
    const move = (id: string, body: object) => api(a, "PATCH", `/nodes/${id}`, body);
    expect((await move(outer, { parent_id: inner })).body.code).toBe("cycle");
    expect((await move(outer, { parent_id: outer })).body.code).toBe("cycle");
    expect((await move(inner, { parent_id: loose })).body.code).toBe("bad_parent");
    expect((await move(inner, { collection_id: d, parent_id: outer })).body.code).toBe("bad_parent");
    expect((await move(loose, { parent_id: inner })).status).toBe(204);
    expect((await move(outer, { collection_id: d })).status).toBe(204);
    const nodes = (await api(a, "GET", "/tree")).body.nodes;
    expect(nodes.map((n: any) => n.collection_id)).toEqual([d, d, d, d]);
    expect(nodes.find((n: any) => n.id === note).parent_id).toBe(inner);
  });

  it("trashes a folder with everything in it and restores it in one step", async () => {
    const a = await h.login("alice");
    const c = await collection(a), folder = await node(a, c, "folder");
    const note = await node(a, c, "note", folder), earlier = await node(a, c, "note", folder);
    await api(a, "DELETE", `/nodes/${earlier}`);
    await api(a, "DELETE", `/nodes/${folder}`);
    expect((await ids(a)).nodes).toEqual([]);
    expect((await ids(a, "/trash")).nodes).toEqual([folder]); // what is inside travels with the folder
    expect((await api(a, "PATCH", `/nodes/${note}`, { title: "x" })).body.code).toBe("trashed");
    expect((await api(a, "POST", `/nodes/${earlier}/restore`)).body.code).toBe("parent_trashed");
    expect((await api(a, "POST", `/nodes/${folder}/restore`)).status).toBe(204);
    expect((await ids(a)).nodes).toEqual([folder, note].sort()); // the earlier delete stays deleted
    expect((await ids(a, "/trash")).nodes).toEqual([earlier]);
  });

  it("trashes and restores a whole collection; a repeated delete keeps the first date", async () => {
    const a = await h.login("alice");
    const c = await collection(a), note = await node(a, c, "note");
    await api(a, "DELETE", `/collections/${c}`);
    const first = (await api(a, "GET", "/trash")).body.collections[0].deleted_at;
    await api(a, "DELETE", `/collections/${c}`);
    expect((await api(a, "GET", "/trash")).body.collections[0].deleted_at).toBe(first);
    expect(await ids(a)).toEqual({ collections: [], nodes: [] });
    expect((await api(a, "POST", "/nodes", { id: uid(), collection_id: c, kind: "note", title: "x", position: "a0" })).body.code).toBe("trashed");
    await api(a, "POST", `/collections/${c}/restore`);
    expect(await ids(a)).toEqual({ collections: [c], nodes: [note] });
  });

  it("validates input", async () => {
    const a = await h.login("alice");
    const c = await collection(a);
    for (const bad of [{ name: "" }, { color: "red; x" }, { icon: "<svg>" }, { owner_id: uid() }]) {
      expect((await api(a, "PATCH", `/collections/${c}`, bad)).status).toBe(400);
    }
    expect((await api(a, "POST", "/nodes", { id: "1", collection_id: c, kind: "page", title: "x", position: "a0" })).status).toBe(400);
  });

  it("tells the open tabs of members over SSE, and nobody else", async () => {
    const base = await h.listen();
    const a = await h.login("alice"), b = await h.login("bob");
    const listen = async (s: Session) => {
      const stop = new AbortController();
      const res = await fetch(`${base}/sync/events`, { headers: { authorization: `Bearer ${s.access_token}` }, signal: stop.signal });
      let text = "";
      void (async () => { for await (const chunk of res.body!) text += Buffer.from(chunk).toString(); })().catch(() => {});
      return { text: () => text, stop: () => stop.abort() };
    };
    const mine = await listen(a), other = await listen(b);
    await waitFor(() => mine.text().includes("event: seq") && other.text().includes("event: seq"));
    await collection(a);
    await waitFor(() => mine.text().includes("event: notes"));
    expect(other.text()).not.toContain("event: notes");
    mine.stop(); other.stop();
  });
});
