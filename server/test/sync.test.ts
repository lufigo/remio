import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (offset: number, dev = "aaaa", c = 0) => `${now + offset}.${String(c).padStart(4, "0")}.${dev}`;

describe.skipIf(!url)("sync", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) =>
    h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0, limit = 500) =>
    h.call("GET", `/sync/pull?cursor=${cursor}&limit=${limit}`, undefined, s.access_token);
  const newList = (listId: string, name = "L") => ({
    change_id: uid(), entity: "list", id: listId, list_id: listId,
    fields: { name: f(name, hl(0)), position: f("a0", hl(0)) },
  });
  const task = (listId: string, id = uid(), extra: any = {}) => ({
    change_id: uid(), entity: "task", id, list_id: listId,
    fields: { title: f("T", hl(1)), position: f("a0", hl(1)), ...extra },
  });

  it("creates a list with an owner membership and pulls it back", async () => {
    const a = await h.login("alice");
    const listId = uid();
    const r = await push(a, [newList(listId)]);
    expect(r.body.results[0].status).toBe("applied");
    const p = await pull(a);
    expect(p.body.records.map((x: any) => x.entity).sort()).toEqual(["list", "list_member"]);
    expect(p.body.has_more).toBe(false);
  });

  it("is idempotent: replaying a batch returns the same results and changes nothing", async () => {
    const a = await h.login("alice");
    const listId = uid();
    const batch = [newList(listId), task(listId)];
    const r1 = await push(a, batch);
    const cursor = (await pull(a)).body.next_cursor;
    const r2 = await push(a, batch);
    expect(r2.body.results).toEqual(r1.body.results);
    expect((await pull(a, cursor)).body.records).toEqual([]);
  });

  it("per-field LWW: higher HLC wins whatever the arrival order, other fields survive", async () => {
    const a = await h.login("alice");
    const listId = uid(), id = uid();
    await push(a, [newList(listId), task(listId, id)]);
    await push(a, [{ change_id: uid(), entity: "task", id, list_id: listId, fields: { title: f("new", hl(100)) } }]);
    const late = await push(a, [{ change_id: uid(), entity: "task", id, list_id: listId, fields: { title: f("old", hl(50)), notes: f("n", hl(50)) } }]);
    expect(late.body.results[0]).toMatchObject({ status: "partial", lost_fields: ["title"] });
    const t = (await pull(a)).body.records.find((x: any) => x.id === id);
    expect(t.fields.title.v).toBe("new");
    expect(t.fields.notes.v).toBe("n");
  });

  it("HLC ties are broken by device id deterministically", async () => {
    const a = await h.login("alice");
    const listId = uid(), id = uid();
    await push(a, [newList(listId), task(listId, id)]);
    const set = (v: string, dev: string) => ({ change_id: uid(), entity: "task", id, list_id: listId, fields: { notes: f(v, hl(10, dev)) } });
    await push(a, [set("from-b", "bbbb"), set("from-a", "aaaa")]);
    expect((await pull(a)).body.records.find((x: any) => x.id === id).fields.notes.v).toBe("from-b");
  });

  it("tombstones propagate and are final", async () => {
    const a = await h.login("alice");
    const listId = uid(), id = uid();
    await push(a, [newList(listId), task(listId, id)]);
    const cursor = (await pull(a)).body.next_cursor;
    await push(a, [{ change_id: uid(), entity: "task", id, list_id: listId, fields: {}, deleted: hl(20) }]);
    // a later edit does not resurrect
    await push(a, [{ change_id: uid(), entity: "task", id, list_id: listId, fields: { title: f("edit", hl(30)) } }]);
    const rec = (await pull(a, cursor)).body.records.find((x: any) => x.id === id);
    expect(rec.deleted).toBe(hl(20));
  });

  it("isolates users: no pull, push or id probing across lists", async () => {
    const a = await h.login("alice");
    const b = await h.login("bob");
    const listId = uid(), id = uid();
    await push(a, [newList(listId), task(listId, id)]);
    expect((await pull(b)).body.records).toEqual([]);
    const evil = await push(b, [
      { change_id: uid(), entity: "task", id: uid(), list_id: listId, fields: { title: f("x", hl(1)), position: f("a", hl(1)) } },
      { change_id: uid(), entity: "task", id, list_id: uid(), fields: { title: f("x", hl(5)) } }, // claim own list for alice's task
      { change_id: uid(), entity: "list", id: listId, list_id: listId, fields: { name: f("hijack", hl(9)) } },
    ]);
    expect(evil.body.results.map((r: any) => r.error?.code)).toEqual(["forbidden", "forbidden", "forbidden"]);
  });

  it("rejects bad input: future HLC, unknown field, missing required, wrong device, bad ids", async () => {
    const a = await h.login("alice");
    const listId = uid();
    await push(a, [newList(listId)]);
    const t = (fields: any) => ({ change_id: uid(), entity: "task", id: uid(), list_id: listId, fields });
    const r = await push(a, [
      t({ title: f("x", hl(10 * 60_000)), position: f("a", hl(1)) }),
      t({ title: f("x", hl(1)), position: f("a", hl(1)), evil: f(1, hl(1)) }),
      t({ title: f("x", hl(1)) }),
      t({ title: f("", hl(1)), position: f("a", hl(1)) }),
      t({ title: f("x", "garbage"), position: f("a", hl(1)) }),
    ]);
    expect(r.body.results.map((x: any) => x.error.code)).toEqual(["hlc_too_far_ahead", "validation", "validation", "validation", "validation"]);
    expect((await h.call("POST", "/sync/push", { device_id: uid(), changes: [] }, a.access_token)).status).toBe(403);
    expect((await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [{ nope: 1 }] }, a.access_token)).status).toBe(400);
  });

  it("subtasks: one level only; assignee must be a member", async () => {
    const a = await h.login("alice");
    const b = await h.login("bob");
    const listId = uid(), p = uid(), c = uid(), g = uid();
    await push(a, [newList(listId), task(listId, p), task(listId, c, { parent_id: f(p, hl(1)) })]);
    const r = await push(a, [
      task(listId, g, { parent_id: f(c, hl(1)) }), // grandchild
      { change_id: uid(), entity: "task", id: p, list_id: listId, fields: { parent_id: f(g, hl(2)) } }, // cycle-ish
      { change_id: uid(), entity: "task", id: p, list_id: listId, fields: { parent_id: f(c, hl(2)) } }, // parent with children
      { change_id: uid(), entity: "task", id: c, list_id: listId, fields: { assignee_id: f(b.device_id && uid(), hl(2)) } },
    ]);
    expect(r.body.results.map((x: any) => x.status)).toEqual(["rejected", "rejected", "rejected", "rejected"]);
  });

  it("completion: duplicate occurrence is dropped, delete is refused, caller is enforced", async () => {
    const a = await h.login("alice");
    const listId = uid(), id = uid();
    await push(a, [newList(listId), task(listId, id)]);
    const me = (await h.call("GET", "/me", undefined, a.access_token)).body.id;
    const comp = (completedBy = me, cid = uid()) => ({
      change_id: uid(), entity: "completion", id: cid, list_id: listId,
      fields: { task_id: f(id, hl(1)), occurrence_date: f("2027-01-01", hl(1)), completed_at: f("2027-01-01T10:00:00Z", hl(1)), completed_by: f(completedBy, hl(1)) },
    });
    const first = comp();
    const r = await push(a, [first, comp(), comp(uid()), { change_id: uid(), entity: "completion", id: first.id, list_id: listId, fields: {}, deleted: hl(5) }]);
    expect(r.body.results.map((x: any) => x.error?.code ?? x.status)).toEqual(["applied", "duplicate", "validation", "append_only"]);
  });

  it("tags: duplicate name per list conflicts, task_tag must reference the same list", async () => {
    const a = await h.login("alice");
    const l1 = uid(), l2 = uid(), t1 = uid(), g1 = uid(), g2 = uid();
    const tag = (listId: string, id: string, name: string) => ({ change_id: uid(), entity: "tag", id, list_id: listId, fields: { name: f(name, hl(1)) } });
    await push(a, [newList(l1), newList(l2), task(l1, t1), tag(l1, g1, "Work"), tag(l2, g2, "Home")]);
    const r = await push(a, [
      tag(l1, uid(), "work"),
      { change_id: uid(), entity: "task_tag", id: uid(), list_id: l1, fields: { task_id: f(t1, hl(1)), tag_id: f(g2, hl(1)) } },
      { change_id: uid(), entity: "task_tag", id: uid(), list_id: l1, fields: { task_id: f(t1, hl(1)), tag_id: f(g1, hl(1)) } },
    ]);
    expect(r.body.results.map((x: any) => x.error?.code ?? x.status)).toEqual(["conflict", "validation", "applied"]);
  });

  it("pull paginates by seq without gaps or repeats", async () => {
    const a = await h.login("alice");
    const listId = uid();
    await push(a, [newList(listId), ...Array.from({ length: 7 }, () => task(listId))]);
    const seen: string[] = [];
    let cursor = 0, more = true, last = 0;
    while (more) {
      const p = (await pull(a, cursor, 3)).body;
      for (const r of p.records) { expect(r.seq).toBeGreaterThan(last); last = r.seq; seen.push(r.id); }
      cursor = p.next_cursor; more = p.has_more;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(1 + 1 + 7); // list + owner membership + tasks
  });

  it("expired cursor returns 410, a fresh sync never does", async () => {
    const a = await h.login("alice");
    await push(a, [newList(uid())]);
    await h.pool.query("insert into sync_state (id, purged_seq) values (1, 100)");
    expect((await pull(a, 5)).status).toBe(410);
    expect((await pull(a, 5)).body.code).toBe("cursor_expired");
    expect((await pull(a, 0)).status).toBe(200);
    expect((await pull(a, 100)).status).toBe(200);
  });

  it("list_removed comes through pull and old completed tasks are not synced", async () => {
    const a = await h.login("alice");
    const listId = uid(), id = uid();
    await push(a, [newList(listId), task(listId, id, { completed_at: f(new Date(now - 100 * 86_400_000).toISOString(), hl(1)) })]);
    expect((await pull(a)).body.records.some((r: any) => r.id === id)).toBe(false);
    const me = (await h.call("GET", "/me", undefined, a.access_token)).body.id;
    await h.pool.query("insert into list_removals (id, list_id, user_id) values (gen_random_uuid(), $1, $2)", [listId, me]);
    expect((await pull(a)).body.list_removed[0].list_id).toBe(listId);
  });
});
