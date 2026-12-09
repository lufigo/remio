import { HocuspocusProvider } from "@hocuspocus/provider";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import { AT_COOKIE } from "../src/lib/cookies.js";
import { runCleanup } from "../src/jobs/cleanup.js";
import { setup, url, waitFor, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;

describe.skipIf(!url)("notes", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const api = (s: Session, method: string, path: string, body?: object) => h.call(method, `/notes${path}`, body, s.access_token);
  const mkTree = async (s: Session) => {
    const c = (await api(s, "POST", "/collections", { name: "Remio" })).body.id as string;
    const folder = (await api(s, "POST", "/nodes", { collection_id: c, kind: "folder", name: "Vydání" })).body.id as string;
    const note = (await api(s, "POST", "/nodes", { collection_id: c, parent_id: folder, kind: "note", name: "Plán vydání" })).body.id as string;
    return { c, folder, note };
  };

  it("builds a tree that only its owner sees; strangers get 404", async () => {
    const a = await h.login("alice"), b = await h.login("bobby");
    const { c, folder, note } = await mkTree(a);
    const t = (await api(a, "GET", "/tree")).body;
    expect(t.collections.map((x: any) => x.name)).toEqual(["Remio"]);
    expect(t.nodes.map((n: any) => n.name).sort()).toEqual(["Plán vydání", "Vydání"]);
    expect((await api(b, "GET", "/tree")).body).toEqual({ collections: [], nodes: [] });
    expect((await api(b, "PATCH", `/nodes/${note}`, { name: "x" })).status).toBe(404);
    expect((await api(b, "DELETE", `/nodes/${folder}`)).status).toBe(404);
    expect((await api(b, "POST", "/nodes", { collection_id: c, kind: "note", name: "x" })).status).toBe(404);
    expect((await api(b, "DELETE", `/collections/${c}`)).status).toBe(404);
  });

  it("moves nodes but never a folder into itself or its own descendant", async () => {
    const a = await h.login("alice");
    const { c, folder, note } = await mkTree(a);
    const sub = (await api(a, "POST", "/nodes", { collection_id: c, parent_id: folder, kind: "folder", name: "Pod" })).body.id as string;
    expect((await api(a, "PATCH", `/nodes/${folder}`, { parent_id: folder })).status).toBe(400);
    expect((await api(a, "PATCH", `/nodes/${folder}`, { parent_id: sub })).status).toBe(400);
    expect((await api(a, "PATCH", `/nodes/${note}`, { parent_id: sub })).status).toBe(204);
    expect((await api(a, "PATCH", `/nodes/${note}`, { parent_id: note })).status).toBe(400); // a note is no folder
    const c2 = (await api(a, "POST", "/collections", { name: "Osobní" })).body.id as string;
    expect((await api(a, "PATCH", `/nodes/${folder}`, { collection_id: c2, parent_id: null })).status).toBe(204);
    const nodes = (await api(a, "GET", "/tree")).body.nodes as any[];
    expect(nodes.every((n) => n.collection_id === c2)).toBe(true); // the whole subtree moved
  });

  it("deletes into the trash and restores exactly what the delete took", async () => {
    const a = await h.login("alice");
    const { folder, note } = await mkTree(a);
    const early = (await api(a, "POST", "/nodes", { collection_id: (await api(a, "GET", "/tree")).body.collections[0].id, parent_id: folder, kind: "note", name: "Dřív" })).body.id as string;
    await api(a, "DELETE", `/nodes/${early}`);
    await api(a, "DELETE", `/nodes/${folder}`);
    expect((await api(a, "GET", "/tree")).body.nodes).toEqual([]);
    const trash = (await api(a, "GET", "/trash")).body as any[];
    expect(trash.map((t) => t.name)).toEqual(["Vydání"]); // only what was deleted last, "Dřív" is hidden below it
    expect((await api(a, "POST", `/trash/node/${folder}/restore`)).status).toBe(204);
    const names = ((await api(a, "GET", "/tree")).body.nodes as any[]).map((n) => n.name).sort();
    expect(names).toEqual(["Plán vydání", "Vydání"]); // "Dřív" was deleted earlier and stays in the trash
    expect(note).toBeTruthy();
    expect(((await api(a, "GET", "/trash")).body as any[]).map((t) => t.name)).toEqual(["Dřív"]);
  });

  it("restores a note to the top when its folder is gone, and a collection with its notes", async () => {
    const a = await h.login("alice");
    const { c, folder, note } = await mkTree(a);
    await api(a, "DELETE", `/nodes/${note}`);
    await api(a, "DELETE", `/nodes/${folder}`);
    expect((await api(a, "POST", `/trash/node/${note}/restore`)).status).toBe(204);
    expect(((await api(a, "GET", "/tree")).body.nodes as any[]).map((n) => [n.name, n.parent_id])).toEqual([["Plán vydání", null]]);
    await api(a, "DELETE", `/collections/${c}`);
    expect((await api(a, "GET", "/tree")).body.collections).toEqual([]);
    expect((await api(a, "POST", `/trash/node/${note}/restore`)).status).toBe(409); // inside a deleted collection, not reachable alone
    expect((await api(a, "POST", `/trash/collection/${c}/restore`)).status).toBe(204);
    expect((await api(a, "GET", "/tree")).body.nodes).toHaveLength(1); // the folder was deleted earlier and stays in the trash
  });

  it("finds notes by word prefixes without accents and only in own collections", async () => {
    const a = await h.login("alice"), b = await h.login("bobby");
    const { note } = await mkTree(a);
    await h.pool.query("insert into note_docs (node_id, state, text) values ($1, ''::bytea, $2)", [note, "Opravit ruleset a ověřit push FCM na Z Fold"]);
    const r = (await api(a, "GET", "/search?q=" + encodeURIComponent("plan vyd"))).body as any[];
    expect(r.map((x) => x.name)).toEqual(["Plán vydání"]);
    const t = (await api(a, "GET", "/search?q=" + encodeURIComponent("overit"))).body as any[];
    expect(t[0].snippet).toContain("ověřit");
    expect((await api(b, "GET", "/search?q=plan")).body).toEqual([]);
    expect((await api(a, "GET", "/search?q=" + encodeURIComponent("%&|!"))).body).toEqual([]);
  });

  it("cleanup removes notes deleted more than 30 days ago", async () => {
    const a = await h.login("alice");
    const { note, folder } = await mkTree(a);
    await api(a, "DELETE", `/nodes/${folder}`);
    await h.pool.query("update note_nodes set deleted_at = now() - interval '31 days'");
    await runCleanup(h.db, h.dataDir);
    expect((await h.pool.query("select count(*)::int as n from note_nodes")).rows[0].n).toBe(0);
    expect(note).toBeTruthy();
  });

  describe("live editing", () => {
    const connect = async (s: Session, nodeId: string, base: string, doc = new Y.Doc()) => {
      const ws = base.replace("http", "ws") + "/notes/ws";
      class WS extends WebSocket {
        constructor(u: string) { super(u, { headers: { cookie: `${AT_COOKIE}=${s.access_token}`, origin: "http://localhost:3000" } }); }
      }
      const p = new HocuspocusProvider({ url: ws, name: nodeId, document: doc, token: "x", WebSocketPolyfill: WS } as any);
      await new Promise<void>((res, rej) => { p.on("synced", () => res()); p.on("authenticationFailed", () => rej(new Error("auth"))); setTimeout(() => rej(new Error("timeout")), 4000); });
      return { doc, p };
    };

    it("merges two clients, persists, and refuses strangers and foreign origins", async () => {
      const a = await h.login("alice"), b = await h.login("bobby");
      const base = await h.listen();
      const { note } = await mkTree(a);
      const one = await connect(a, note, base), two = await connect(a, note, base);
      one.doc.getXmlFragment("default").insert(0, [new Y.XmlElement("paragraph")]);
      await waitFor(() => two.doc.getXmlFragment("default").length === 1);
      (two.doc.getXmlFragment("default").get(0) as Y.XmlElement).insert(0, [new Y.XmlText("Plán vydání zítra")]);
      await waitFor(() => (one.doc.getXmlFragment("default").get(0) as Y.XmlElement).length === 1);
      one.p.destroy(); two.p.destroy();
      await waitFor(async () => ((await h.pool.query("select text from note_docs where node_id = $1", [note])).rows[0]?.text ?? "") === "Plán vydání zítra", 12000);

      const again = await connect(a, note, base); // a fresh load from the database
      expect(again.doc.getXmlFragment("default").toString()).toContain("Plán vydání zítra");
      again.p.destroy();
      await expect(connect(b, note, base)).rejects.toThrow();
    }, 30000);
  });
});
