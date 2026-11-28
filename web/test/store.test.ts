import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Rec } from "../src/lib/merge";

const h = "1000.0000.aaaa";
const rec = (entity: Rec["entity"], id: string, list_id: string, f: Record<string, unknown>, deleted: string | null = null): Rec =>
  ({ entity, id, list_id, seq: 1, deleted, fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { v, hlc: h }])) });

let mod: typeof import("../src/lib/store.svelte");
const pushed: any[] = [];
const memberCalls: string[] = [];
const calls: { url: string; method: string; body?: unknown }[] = [];

beforeAll(async () => {
  const mem = new Map<string, string>();
  vi.stubGlobal("location", { hash: "" });
  vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
  vi.stubGlobal("navigator", { language: "en" });
  vi.stubGlobal("fetch", async (url: string, init?: { body?: any; method?: string }) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/members")) memberCalls.push(url);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body });
    if (url.endsWith("/lists/L2/members")) return ok([{ user_id: "u1", display_name: "U", role: "owner" }, { user_id: "u2", display_name: "Bea", role: "member" }]);
    if (url.includes("/sync/push")) {
      const body = JSON.parse(init!.body!);
      pushed.push(body.changes);
      return ok({ results: body.changes.map(() => ({ status: "applied" })), server_hlc: "2000.0000.srv" });
    }
    return ok({ records: [], list_removed: [], next_cursor: 0, has_more: false, server_hlc: "2000.0000.srv" });
  });
  mod = await import("../src/lib/store.svelte");
  const s = mod.store;
  s.me = { id: "u1", display_name: "U", role: "user", device_id: "d1", prefs: { locale: "en", all_day_time: "09:00", notify_assigned: true } };
  s.recs.list.L1 = rec("list", "L1", "L1", { name: "Home", position: "a" });
  s.recs.list.L2 = rec("list", "L2", "L2", { name: "Work", position: "b" });
  s.recs.task.T1 = rec("task", "T1", "L1", { title: "Buy milk", notes: "organic", position: "a" });
  s.recs.task.T2 = rec("task", "T2", "L2", { title: "Report", position: "a" });
  s.recs.task.T3 = rec("task", "T3", "L1", { title: "Done thing", position: "b", completed_at: "2026-01-01T00:00:00Z" });
  s.recs.tag.G1 = rec("tag", "G1", "L1", { name: "Errands" });
  s.recs.tag.G2 = rec("tag", "G2", "L2", { name: "errands" });
  s.recs.task_tag.X1 = rec("task_tag", "X1", "L1", { task_id: "T1", tag_id: "G1" });
  s.recs.task_tag.X2 = rec("task_tag", "X2", "L2", { task_id: "T2", tag_id: "G2" });
  s.recs.list_member.M1 = rec("list_member", "M1", "L2", { user_id: "u1", role: "owner" });
  s.recs.list_member.M2 = rec("list_member", "M2", "L2", { user_id: "u2", role: "member" });
  s.recs.list_member.M3 = rec("list_member", "M3", "L1", { user_id: "u1", role: "owner" });
  s.recs.task_tag.X3 = rec("task_tag", "X3", "L1", { task_id: "T3", tag_id: "G1" }, "9.0000.a"); // removed tag link
});

describe("hash routes", () => {
  it("parses tag views and falls back on junk", () => {
    expect(mod.parseHash("#/tag/er%20rands")).toEqual({ kind: "tag", key: "er rands" });
    expect(mod.parseHash("#/tag/%E0%A4%A")).toEqual({ kind: "smart", smart: "today" });
    expect(mod.parseHash("#/list/abc-1")).toEqual({ kind: "list", id: "abc-1" });
  });
});

describe("tags, search and subtasks in the store", () => {
  it("groups same-named tags across lists and ignores removed links", () => {
    const s = mod.store;
    expect(s.tagGroups).toEqual([{ key: "errands", name: "Errands", count: 2 }]);
    expect(s.tagsOf.get("T3")).toBeUndefined();
  });
  it("tag view lists open tasks of every list", () => {
    const s = mod.store;
    s.view = { kind: "tag", key: "errands" };
    expect(s.rows.map((r) => r.task.id).sort()).toEqual(["T1", "T2"]);
  });
  it("search matches title, notes and tags, completed last", () => {
    const s = mod.store;
    s.query = "ORGANIC";
    expect(s.rows.map((r) => r.task.id)).toEqual(["T1"]);
    s.query = "e";
    expect(s.rows.at(-1)!.task.id).toBe("T3");
    s.query = "";
  });
  it("addTag reuses the list's tag case-insensitively, creates a missing one in the same batch", () => {
    const s = mod.store;
    pushed.length = 0;
    s.addTag(s.tasks.find((x) => x.id === "T1")!, "#new tag");
    s.addTag(s.tasks.find((x) => x.id === "T2")!, "ERRANDS"); // T2 already has it: no-op
    expect(pushed).toHaveLength(1);
    expect(pushed[0].map((c: any) => c.entity)).toEqual(["tag", "task_tag"]);
    expect(pushed[0][1].fields.tag_id.v).toBe(pushed[0][0].id);
    pushed.length = 0;
    s.addTag(s.tasks.find((x) => x.id === "T3")!, "errands"); // reuse G1
    expect(pushed[0].map((c: any) => c.entity)).toEqual(["task_tag"]);
    expect(pushed[0][0].fields.tag_id.v).toBe("G1");
  });
  it("subtasks only one level deep", () => {
    const s = mod.store;
    pushed.length = 0;
    s.addSubtask(s.tasks.find((x) => x.id === "T1")!, "child");
    expect(pushed[0][0].fields.parent_id.v).toBe("T1");
    const child = s.tasks.find((x) => x.parentId === "T1")!;
    pushed.length = 0;
    s.addSubtask(child, "grandchild");
    expect(pushed).toHaveLength(0);
  });
});

describe("sharing and attachments in the store", () => {
  it("knows which lists are shared and fetches names only for those", async () => {
    const s = mod.store;
    expect([...s.sharedLists]).toEqual(["L2"]);
    await s.sync();
    await vi.waitFor(() => expect(s.nameOf("L2", "u2")).toBe("Bea"));
    expect([...new Set(memberCalls)]).toEqual(["/api/v1/lists/L2/members"]); // the solo list L1 is never fetched
    expect(s.nameOf("L2", "u1")).toBe("U");
  });
  it("uploads: metadata with the SHA-256 first, then the file, empty and oversize files are refused", async () => {
    const s = mod.store;
    const task = s.tasks.find((x) => x.id === "T1")!;
    pushed.length = 0; calls.length = 0;
    await s.upload(task, new File(["hello"], "a.txt", { type: "text/plain" }));
    const ch = pushed[0][0];
    expect(ch.entity).toBe("attachment");
    expect(ch.fields.sha256.v).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    expect(ch.fields).toMatchObject({ filename: { v: "a.txt" }, size_bytes: { v: 5 }, task_id: { v: "T1" } });
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe(`/api/v1/attachments/${ch.id}`);
    expect(s.attachmentsOf("T1")[0]).toMatchObject({ filename: "a.txt", size: 5, uploaded: false });
    pushed.length = 0;
    await s.upload(task, new File([], "empty"));
    await s.upload(task, { size: 26 * 1024 * 1024 } as File);
    expect(pushed).toHaveLength(0);
  });
});
