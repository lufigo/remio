import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runCleanup } from "../src/jobs/cleanup.js";
import { snippet } from "../src/modules/notes/routes.js";
import { readZip, setup, uid, url, type Session } from "./helpers.js";

describe("snippet", () => {
  it("cuts around the first matching word, ignoring case and accents", () => {
    const text = `${"x ".repeat(60)}Příliš žluťoučký kůň ${"y ".repeat(60)}`;
    const s = snippet(text, ["zlutoucky"]);
    expect(s).toContain("žluťoučký");
    expect(s.startsWith("…") && s.endsWith("…")).toBe(true);
    expect(snippet("short text", ["nothing"])).toBe("short text");
  });
});

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("notes search, export and cleanup", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const api = (s: Session, method: string, p: string, body?: object) => h.call(method, `/notes${p}`, body, s.access_token);
  async function coll(s: Session, name = "C") { const id = uid(); await api(s, "POST", "/collections", { id, name, position: "a0" }); return id; }
  async function node(s: Session, c: string, kind: "folder" | "note", title: string, parent: string | null = null) {
    const id = uid();
    await api(s, "POST", "/nodes", { id, collection_id: c, parent_id: parent, kind, title, position: "a0" });
    return id;
  }
  const text = (id: string, t: string) => h.pool.query("insert into note_docs (note_id, state, text) values ($1, $2, $3)", [id, Buffer.alloc(1), t]);
  const search = async (s: Session, q: string) => (await api(s, "GET", `/search?q=${encodeURIComponent(q)}`)).body as { id: string; title: string; snippet: string }[];

  it("finds notes by title and body, ignoring accents, by word start, only the user's live notes", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await coll(a), f = await node(a, c, "folder", "F");
    const n1 = await node(a, c, "note", "Nákupní seznam", f), n2 = await node(a, c, "note", "Other");
    await text(n2, "Zítra koupit mléko a chléb");
    expect((await search(a, "nakupni")).map((r) => r.id)).toEqual([n1]);
    expect((await search(a, "mle chl")).map((r) => r.id)).toEqual([n2]);
    expect((await search(a, "mleko"))[0]!.snippet).toContain("mléko");
    expect(await search(a, "zzz")).toEqual([]);
    expect(await search(a, "!!!")).toEqual([]);
    expect(await search(b, "nakupni")).toEqual([]); // not shared
    await api(a, "DELETE", `/nodes/${f}`); // trashing the folder hides its notes
    expect(await search(a, "nakupni")).toEqual([]);
    await api(a, "POST", `/nodes/${f}/restore`);
    expect(await search(a, "nakupni")).toHaveLength(1);
    await api(a, "DELETE", `/collections/${c}`);
    expect(await search(a, "other")).toEqual([]);
    expect((await api(a, "GET", "/search")).status).toBe(400);
  });

  it("gives notes in the tree a one-line preview and the time of the last content change (D-076)", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await coll(a), f = await node(a, c, "folder", "F");
    const n1 = await node(a, c, "note", "N1", f), n2 = await node(a, c, "note", "N2");
    await text(n1, `Nadpis\n\n  první   řádek\t${"slovo ".repeat(80)}`);
    const nodes = (await api(a, "GET", "/tree")).body.nodes as { id: string; preview?: string; edited_at?: string | null }[];
    const one = nodes.find((n) => n.id === n1)!;
    expect(one.preview!.startsWith("Nadpis první řádek slovo")).toBe(true);
    expect(one.preview!.length).toBe(160);
    expect(Date.parse(one.edited_at!)).not.toBeNaN();
    expect(nodes.find((n) => n.id === n2)).toMatchObject({ preview: "", edited_at: null }); // no document yet
    expect(nodes.find((n) => n.id === f)).not.toHaveProperty("preview");
    const bob = (await h.call("GET", "/me", undefined, b.access_token)).body.id as string;
    expect((await api(a, "PUT", `/nodes/${n1}/shares/${bob}`, { role: "viewer" })).status).toBe(204);
    const shared = (await api(b, "GET", "/tree")).body.shared as { id: string; preview: string }[];
    expect(shared.find((n) => n.id === n1)?.preview.startsWith("Nadpis první")).toBe(true);
  });

  it("puts a title hit before a body hit", async () => {
    const a = await h.login("alice");
    const c = await coll(a), body = await node(a, c, "note", "Aaa"), title = await node(a, c, "note", "Rozpočet");
    await text(body, "rozpočet v těle");
    expect((await search(a, "rozpocet")).map((r) => r.id)).toEqual([title, body]);
  });

  it("purges notes trashed more than 30 days ago with their docs and files, and keeps the rest", async () => {
    const a = await h.login("alice");
    const c = await coll(a), oldF = await node(a, c, "folder", "old"), oldN = await node(a, c, "note", "in old", oldF), keep = await node(a, c, "note", "keep");
    const gone = await coll(a, "gone");
    const goneN = await node(a, gone, "note", "x");
    await text(oldN, "t"); await text(keep, "t"); await text(goneN, "t");
    const up = (n: string) => h.raw("POST", `/notes/nodes/${n}/files?name=a.bin`, a.access_token, Buffer.from("bytes"));
    const f1 = (await up(oldN)).json().id, f2 = (await up(keep)).json().id, f3 = (await up(goneN)).json().id;
    await api(a, "DELETE", `/nodes/${oldF}`); await api(a, "DELETE", `/collections/${gone}`);
    await h.pool.query("update note_nodes set deleted_at = now() - interval '29 days' where id = $1", [oldF]);
    await h.pool.query("update note_collections set deleted_at = now() - interval '29 days' where id = $1", [gone]);
    await runCleanup(h.db, h.dataDir);
    expect((await h.pool.query("select count(*)::int n from note_nodes")).rows[0].n).toBe(4); // nothing due yet at 29 days
    await h.pool.query("update note_nodes set deleted_at = now() - interval '31 days' where id = $1", [oldF]);
    await h.pool.query("update note_collections set deleted_at = now() - interval '31 days' where id = $1", [gone]);
    await runCleanup(h.db, h.dataDir);
    const left = (await h.pool.query("select id from note_nodes")).rows.map((r) => r.id);
    expect(left).toEqual([keep]);
    expect((await h.pool.query("select count(*)::int n from note_docs")).rows[0].n).toBe(1);
    const file = (id: string) => path.join(h.dataDir, "attachments", "notes", id);
    expect([existsSync(file(f1)), existsSync(file(f2)), existsSync(file(f3))]).toEqual([false, true, false]);
  });

  it("prunes old automatic snapshots by retention, never a manual one", async () => {
    const a = await h.login("alice");
    const c = await coll(a), n = await node(a, c, "note", "n");
    const add = (reason: string, hours: number) => h.pool.query("insert into note_versions (id, note_id, state, reason, created_at) values (gen_random_uuid(), $1, '\\x', $2, now() - ($3 || ' hours')::interval)", [n, reason, String(hours)]);
    await add("auto", 1); await add("auto", 2); await add("auto", 30); await add("auto", 31); await add("manual", 24 * 500); await add("auto", 24 * 500);
    await runCleanup(h.db, h.dataDir);
    const left = (await h.pool.query("select reason, extract(epoch from now() - created_at)/3600 as h from note_versions order by created_at desc")).rows.map((r) => [r.reason, Math.round(r.h)]);
    expect(left).toEqual([["auto", 1], ["auto", 2], ["auto", 30], ["manual", 12000]]);
  });

  it("includes notes, their text and files in the user's export, without trashed ones", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await coll(a), n = await node(a, c, "note", "Plan"), t = await node(a, c, "note", "Trashed");
    await text(n, "hello world");
    await h.raw("POST", `/notes/nodes/${n}/files?name=a.txt`, a.access_token, Buffer.from("file bytes"));
    await api(a, "DELETE", `/nodes/${t}`);
    const zip = readZip((await h.raw("GET", "/me/export", a.access_token)).rawPayload);
    const data = JSON.parse(zip["data.json"]!.toString());
    expect(data.note_nodes.map((x: any) => x.title)).toEqual(["Plan"]);
    expect(data.note_nodes[0].text).toBe("hello world");
    expect(data.note_files[0].file).toMatch(/^notes-files\//);
    expect(zip[data.note_files[0].file]!.toString()).toBe("file bytes");
    expect(JSON.stringify(data)).not.toContain("storage");
    const other = JSON.parse(readZip((await h.raw("GET", "/me/export", b.access_token)).rawPayload)["data.json"]!.toString());
    expect(other.note_nodes).toEqual([]);
  });
});
