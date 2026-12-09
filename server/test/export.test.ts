import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { f, readZip, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0) => `${now + o}.0000.aaaa`;
const bytes = Buffer.from("exported attachment");

describe.skipIf(!url)("export", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const mk = (entity: string, id: string, list_id: string, fields: any, deleted?: string) =>
    ({ change_id: uid(), entity, id, list_id, fields, ...(deleted ? { deleted } : {}) });
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;

  async function world() {
    const a = await h.login("alice"), b = await h.login("bob");
    const L = uid(), M = uid(), T = uid(), dead = uid(), A = uid();
    await push(a, [
      mk("list", L, L, { name: f("Alice list", hl()), position: f("a", hl()) }),
      mk("task", T, L, { title: f("Keep me", hl()), position: f("a", hl()), remind_time: f("12:00", hl()), remind_date: f("2027-07-30", hl()) }),
      mk("task", dead, L, { title: f("Deleted", hl()), position: f("b", hl()) }),
      mk("attachment", A, L, { task_id: f(T, hl()), filename: f("../../evil.txt", hl()), mime: f("text/plain", hl()), size_bytes: f(bytes.length, hl()), sha256: f(createHash("sha256").update(bytes).digest("hex"), hl()) }),
    ]);
    await push(a, [mk("task", dead, L, {}, hl(10))]);
    await h.raw("PUT", `/attachments/${A}`, a.access_token, bytes);
    await push(b, [mk("list", M, M, { name: f("Bob list", hl()), position: f("a", hl()) }), mk("task", uid(), M, { title: f("Bob secret", hl()), position: f("a", hl()) })]);
    return { a, b, L, M, T, A };
  }
  const get = async (s: Session, p: string) => {
    const r = await h.raw("GET", p, s.access_token);
    return { status: r.statusCode, headers: r.headers, body: r.rawPayload };
  };

  it("exports only the caller's own data as a valid zip, without internals", async () => {
    const { a, A } = await world();
    const r = await get(a, "/me/export");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("application/zip");
    expect(String(r.headers["content-disposition"])).toMatch(/^attachment; filename="remio-export-\d{4}-\d\d-\d\d\.zip"$/);
    const zip = readZip(r.body);
    expect(Object.keys(zip).every((n) => /^(data\.json|attachments\/[0-9a-f-]{36}\/[^/]+)$/.test(n))).toBe(true); // no path traversal in entry names
    const data = JSON.parse(zip["data.json"]!.toString());
    expect(data).toMatchObject({ format: "remio-export", version: 1, scope: "user" });
    expect(data.lists.map((l: any) => l.name)).toEqual(["Alice list"]);
    expect(data.tasks.map((t: any) => t.title)).toEqual(["Keep me"]); // no tombstones, nothing of bob
    expect(data.tasks[0]).toMatchObject({ remind_date: "2027-07-30", remind_time: "12:00" });
    expect(data.users.map((u: any) => u.display_name)).toEqual(["alice"]);
    expect(JSON.stringify(data)).not.toMatch(/storage|hlc|token|oidc|Bob/);
    const att = data.attachments[0];
    expect(att).toMatchObject({ id: A, filename: "../../evil.txt", size_bytes: bytes.length });
    expect(att.file).toMatch(/^attachments\/[0-9a-f-]{36}\/_{1}[^/]*evil\.txt$|^attachments\/[0-9a-f-]{36}\/[^/]*evil\.txt$/);
    expect(zip[att.file]!.equals(bytes)).toBe(true);
  });

  it("includes a user's notes as data and as text files, without other users' or trashed ones", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const mkc = async (s: Session, name: string) => (await h.call("POST", "/notes/collections", { name }, s.access_token)).body.id as string;
    const mkn = async (s: Session, c: string, name: string, parent?: string, kind = "note") =>
      (await h.call("POST", "/notes/nodes", { collection_id: c, kind, name, parent_id: parent ?? null }, s.access_token)).body.id as string;
    const ca = await mkc(a, "Mine"), folder = await mkn(a, ca, "Plans", undefined, "folder");
    await mkn(a, ca, "Kept", folder); const gone = await mkn(a, ca, "Gone"); await h.call("DELETE", `/notes/nodes/${gone}`, undefined, a.access_token);
    await mkn(b, await mkc(b, "Bobs"), "Secret");
    const r = await get(a, "/me/export"), zip = readZip(r.body), data = JSON.parse(zip["data.json"]!.toString());
    expect(data.notes.collections.map((c: any) => c.name)).toEqual(["Mine"]);
    expect(data.notes.nodes.map((n: any) => n.name).sort()).toEqual(["Kept", "Plans"]);
    expect(Object.keys(zip)).toContain("notes/Mine/Plans/Kept.txt");
    expect(Object.keys(zip).some((k) => k.includes("Secret") || k.includes("Gone"))).toBe(false);
  });

  it("an empty account still gets a valid export", async () => {
    const c = await h.login("carol");
    const data = JSON.parse(readZip((await get(c, "/me/export")).body)["data.json"]!.toString());
    expect(data.lists).toEqual([]);
    expect(data.tasks).toEqual([]);
  });

  it("admin export has everyone, can be limited to one user, and is admin only", async () => {
    const { a, b } = await world();
    const all = JSON.parse(readZip((await get(a, "/admin/export")).body)["data.json"]!.toString());
    expect(all.scope).toBe("all");
    expect(all.lists.map((l: any) => l.name).sort()).toEqual(["Alice list", "Bob list"]);
    expect(all.users.map((u: any) => [u.display_name, u.role]).sort()).toEqual([["alice", "admin"], ["bob", "user"]]);
    expect(JSON.stringify(all)).not.toMatch(/oidc|storage/);

    const one = JSON.parse(readZip((await get(a, `/admin/export?user_id=${await meId(b)}`)).body)["data.json"]!.toString());
    expect(one.lists.map((l: any) => l.name)).toEqual(["Bob list"]);

    expect((await get(b, "/admin/export")).status).toBe(403);
    expect((await h.call("GET", "/admin/export")).status).toBe(401);
    expect((await get(a, `/admin/export?user_id=${uid()}`)).status).toBe(404);
    expect((await get(a, "/admin/export?user_id=nope")).status).toBe(400);
    expect((await h.call("GET", "/me/export")).status).toBe(401);
  });

  it("works with the web cookie session (plain link download)", async () => {
    const { a } = await world();
    const r = await h.app.inject({ method: "GET", url: "/api/v1/me/export", headers: { cookie: `remio_at=${a.access_token}` } });
    expect(r.statusCode).toBe(200);
    expect(Object.keys(readZip(r.rawPayload))).toContain("data.json");
  });
});
