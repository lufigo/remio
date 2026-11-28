import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runCleanup } from "../src/jobs/cleanup.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0) => `${now + o}.0000.aaaa`;
const bytes = Buffer.from("attachment bytes");

describe.skipIf(!url)("cleanup (D-015)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const mk = (entity: string, id: string, list_id: string, fields: any, deleted?: string) =>
    ({ change_id: uid(), entity, id, list_id, fields, ...(deleted ? { deleted } : {}) });
  const count = async (table: string, where = "true") => Number((await h.pool.query(`select count(*) from ${table} where ${where}`)).rows[0].count);
  const old = (days: number) => `now() - interval '${days} days'`;
  const attFile = async (id: string) =>
    path.join(h.dataDir, "attachments", (await h.pool.query("select storage_key from attachments where id=$1", [id])).rows[0].storage_key);

  async function seed(s: Session) {
    const L = uid(), T1 = uid(), T2 = uid(), T3 = uid(), G = uid(), A = uid();
    const me = (await h.call("GET", "/me", undefined, s.access_token)).body.id;
    await push(s, [
      mk("list", L, L, { name: f("L", hl()), position: f("a", hl()) }),
      mk("task", T1, L, { title: f("old", hl()), position: f("a", hl()) }),
      mk("task", T2, L, { title: f("recent", hl()), position: f("b", hl()) }),
      mk("task", T3, L, { title: f("live", hl()), position: f("c", hl()) }),
      mk("tag", G, L, { name: f("Work", hl()) }),
      mk("task_tag", uid(), L, { task_id: f(T1, hl()), tag_id: f(G, hl()) }),
      mk("completion", uid(), L, { task_id: f(T1, hl()), occurrence_date: f("2027-01-01", hl()), completed_at: f("2027-01-01T10:00:00Z", hl()), completed_by: f(me, hl()) }),
      mk("attachment", A, L, { task_id: f(T1, hl()), filename: f("a.txt", hl()), mime: f("text/plain", hl()), size_bytes: f(bytes.length, hl()), sha256: f(createHash("sha256").update(bytes).digest("hex"), hl()) }),
    ]);
    expect((await h.raw("PUT", `/attachments/${A}`, s.access_token, bytes)).statusCode).toBe(204);
    return { L, T1, T2, T3, G, A };
  }

  it("purges tombstones older than 30 days with everything attached, keeps the rest, sets purged_seq", async () => {
    const a = await h.login("alice");
    const { L, T1, T2, T3, A } = await seed(a);
    await push(a, [mk("task", T1, L, {}, hl(10)), mk("task", T2, L, {}, hl(10))]);
    await h.pool.query(`update tasks set deleted_at = ${old(40)} where id=$1`, [T1]);
    await h.pool.query(`update tasks set deleted_at = ${old(10)} where id=$1`, [T2]);
    const file = await attFile(A);
    expect(existsSync(file)).toBe(true);
    const seq = Number((await h.pool.query("select seq from tasks where id=$1", [T1])).rows[0].seq);

    const r = await runCleanup(h.db, h.dataDir);
    expect(r).toMatchObject({ files: 1 });
    expect(await count("tasks", `id='${T1}'`)).toBe(0);
    expect(await count("task_tags")).toBe(0);
    expect(await count("completions")).toBe(0);
    expect(await count("attachments")).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(await count("tasks", `id in ('${T2}','${T3}')`)).toBe(2); // 10 days old tombstone and the live one stay
    expect(await count("tags")).toBe(1);
    expect(Number((await h.pool.query("select purged_seq from sync_state")).rows[0].purged_seq)).toBe(seq);

    // clients behind the purge must resync, others continue
    expect((await h.call("GET", `/sync/pull?cursor=${seq - 1}`, undefined, a.access_token)).status).toBe(410);
    expect((await h.call("GET", `/sync/pull?cursor=${seq}`, undefined, a.access_token)).status).toBe(200);
    expect((await h.call("GET", "/sync/pull?cursor=0", undefined, a.access_token)).status).toBe(200);
  });

  it("is idempotent and purged_seq never goes down", async () => {
    const a = await h.login("alice");
    const { L, T1 } = await seed(a);
    await push(a, [mk("task", T1, L, {}, hl(10))]);
    await h.pool.query(`update tasks set deleted_at = ${old(31)} where id=$1`, [T1]);
    await runCleanup(h.db, h.dataDir);
    const first = (await h.pool.query("select purged_seq from sync_state")).rows[0].purged_seq;
    const again = await runCleanup(h.db, h.dataDir);
    expect(again).toMatchObject({ rows: 0, files: 0 });
    expect((await h.pool.query("select purged_seq from sync_state")).rows[0].purged_seq).toBe(first);
  });

  it("a deleted list takes all its records, members and files along", async () => {
    const a = await h.login("alice");
    const { L, A } = await seed(a);
    await push(a, [mk("list", L, L, {}, hl(10))]);
    await h.pool.query(`update lists set deleted_at = ${old(45)}`);
    const file = await attFile(A);
    await runCleanup(h.db, h.dataDir);
    for (const t of ["lists", "list_members", "tasks", "tags", "task_tags", "completions", "attachments"]) expect(await count(t)).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(await count("users")).toBe(1);
  });

  it("purges old removal markers and idempotency records, and counts removals into purged_seq", async () => {
    const a = await h.login("alice");
    const me = (await h.call("GET", "/me", undefined, a.access_token)).body.id;
    const bad = uid();
    await push(a, [mk("list", bad, uid(), {})]); // rejected change, still recorded in sync_changes
    await h.pool.query(`insert into list_removals (id, list_id, user_id, created_at) values (gen_random_uuid(), gen_random_uuid(), $1, ${old(40)}), (gen_random_uuid(), gen_random_uuid(), $1, now())`, [me]);
    const oldSeq = Number((await h.pool.query(`select seq from list_removals where created_at < ${old(30)}`)).rows[0].seq);
    await h.pool.query(`update sync_changes set created_at = ${old(40)}`);
    const bad2 = uid();
    await push(a, [mk("list", bad2, uid(), {})]); // a fresh record
    await runCleanup(h.db, h.dataDir);
    expect(await count("list_removals")).toBe(1);
    expect(await count("sync_changes")).toBe(1);
    expect(Number((await h.pool.query("select purged_seq from sync_state")).rows[0].purged_seq)).toBe(oldSeq);
  });

  it("sweeps orphan files after a day, never files that have a row", async () => {
    const a = await h.login("alice");
    const { A } = await seed(a);
    const dir = path.join(h.dataDir, "attachments", "zz");
    mkdirSync(dir, { recursive: true });
    const write = (name: string, daysAgo: number) => {
      const p = path.join(dir, name);
      writeFileSync(p, "x");
      const t = new Date(Date.now() - daysAgo * 86_400_000);
      utimesSync(p, t, t);
      return p;
    };
    const oldOrphan = write("orphan-old", 2), tmp = write("abc.1234.tmp", 3), fresh = write("orphan-new", 0);
    const real = await attFile(A);
    utimesSync(real, new Date(0), new Date(0)); // very old, but it has a row
    const r = await runCleanup(h.db, h.dataDir);
    expect(r.orphans).toBe(2);
    expect([existsSync(oldOrphan), existsSync(tmp), existsSync(fresh), existsSync(real)]).toEqual([false, false, true, true]);
  });

  it("POST /admin/cleanup is for admins and runs the job", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    expect((await h.call("POST", "/admin/cleanup", undefined, b.access_token)).status).toBe(403);
    expect((await h.call("POST", "/admin/cleanup")).status).toBe(401);
    const { L, T1 } = await seed(a);
    await push(a, [mk("task", T1, L, {}, hl(10))]);
    await h.pool.query(`update tasks set deleted_at = ${old(40)} where id=$1`, [T1]);
    const before = (await h.call("GET", "/admin/stats", undefined, a.access_token)).body;
    expect(before.pending_purge).toBeGreaterThan(0);
    expect((await h.call("POST", "/admin/cleanup", undefined, a.access_token)).status).toBe(202);
    const { waitFor } = await import("./helpers.js");
    await waitFor(async () => (await h.call("GET", "/admin/stats", undefined, a.access_token)).body.pending_purge === 0);
    expect((await h.call("GET", "/admin/stats", undefined, a.access_token)).body.last_cleanup).toMatchObject({ rows: expect.any(Number) });
  });
});
