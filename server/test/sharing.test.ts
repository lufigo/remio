import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;

describe.skipIf(!url)("sharing and attachments", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0) => h.call("GET", `/sync/pull?cursor=${cursor}`, undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, list_id: string, fields: any, deleted?: string) =>
    ({ change_id: uid(), entity, id, list_id, fields, ...(deleted ? { deleted } : {}) });
  const list = (id: string) => mk("list", id, id, { name: f("L", hl()), position: f("a", hl()) });
  const task = (listId: string, id: string, extra: any = {}) =>
    mk("task", id, listId, { title: f("T", hl()), position: f("a", hl()), ...extra });
  const addMember = (s: Session, listId: string, userId: string) =>
    h.call("POST", `/lists/${listId}/members`, { user_id: userId }, s.access_token);

  it("lists member names for members only", async () => {
    const a = await h.login("alice");
    const b = await h.login("bobby");
    const c = await h.login("carol");
    const l = uid();
    await push(a, [list(l)]);
    await addMember(a, l, await meId(b));
    const get = (s: Session) => h.call("GET", `/lists/${l}/members`, undefined, s.access_token);
    expect((await get(b)).body.map((m: any) => `${m.display_name}:${m.role}`)).toEqual(["alice:owner", "bobby:member"]);
    expect((await get(c)).status).toBe(404);
    expect((await h.call("GET", `/lists/${uid()}/members`, undefined, c.access_token)).status).toBe(404);
    await h.call("DELETE", `/lists/${l}/members/${await meId(b)}`, undefined, a.access_token);
    expect((await get(b)).status).toBe(404);
  });

  it("searches active users by name, escaping wildcards, never yourself", async () => {
    const a = await h.login("alice");
    await h.login("bobby");
    await h.login("bob_x");
    await h.login("carol");
    await h.pool.query("update users set status='blocked' where display_name='carol'");
    const names = async (q: string) => (await h.call("GET", `/users/search?q=${encodeURIComponent(q)}`, undefined, a.access_token)).body;
    expect((await names("bo")).map((u: any) => u.display_name)).toEqual(["bob_x", "bobby"]);
    expect((await names("b_b")).map((u: any) => u.display_name)).toEqual([]); // "_" is literal, not a wildcard
    expect(await names("%%")).toEqual([]);
    expect(await names("ca")).toEqual([]); // blocked
    expect(await names("al")).toEqual([]); // not yourself
    expect((await h.call("GET", "/users/search?q=a", undefined, a.access_token)).status).toBe(400);
    expect((await h.call("GET", "/users/search?q=bo")).status).toBe(401);
  });

  it("owner adds a member who then receives the whole list; others see the new membership", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const listId = uid(), t = uid();
    await push(a, [list(listId), task(listId, t), mk("tag", uid(), listId, { name: f("Work", hl()) })]);
    const aCursor = (await pull(a)).body.next_cursor;
    expect((await pull(b)).body.records).toEqual([]);

    expect((await addMember(a, listId, await meId(b))).status).toBe(204);
    expect((await addMember(a, listId, await meId(b))).status).toBe(204); // idempotent
    const pb = (await pull(b)).body;
    expect(pb.records.map((r: any) => r.entity).sort()).toEqual(["list", "list_member", "list_member", "tag", "task"]);
    const newForAlice = (await pull(a, aCursor)).body.records.filter((r: any) => r.entity === "list_member");
    expect(newForAlice.length).toBeGreaterThan(0);

    // bob edits, alice's field-level LWW still works across users, and bob can be assigned
    const r = await push(b, [mk("task", t, listId, { title: f("by bob", hl(10, "bbbb")) })]);
    expect(r.body.results[0].status).toBe("applied");
    const assign = await push(a, [mk("task", t, listId, { assignee_id: f(await meId(b), hl(20)) })]);
    expect(assign.body.results[0].status).toBe("applied");
  });

  it("only the owner can add; unknown, blocked or missing users and lists fail", async () => {
    const a = await h.login("alice"), b = await h.login("bob"), c = await h.login("carol");
    const listId = uid();
    await push(a, [list(listId)]);
    await addMember(a, listId, await meId(b));
    expect((await addMember(b, listId, await meId(c))).status).toBe(403); // member, not owner
    expect((await addMember(c, listId, await meId(c))).status).toBe(403); // stranger
    expect((await addMember(a, listId, uid())).status).toBe(404);
    expect((await addMember(a, uid(), await meId(b))).status).toBe(403);
    const carol = await meId(c);
    await h.pool.query("update users set status='blocked' where display_name='carol'");
    expect((await addMember(a, listId, carol)).status).toBe(404);
  });

  it("removing a member: list_removed, no more access, assignments cleared, can be re-added", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const listId = uid(), t = uid(), bob = await meId(b);
    await push(a, [list(listId), task(listId, t)]);
    await addMember(a, listId, bob);
    await push(a, [mk("task", t, listId, { assignee_id: f(bob, hl(5)) })]);
    const bCursor = (await pull(b)).body.next_cursor;

    expect((await h.call("DELETE", `/lists/${listId}/members/${bob}`, undefined, a.access_token)).status).toBe(204);
    const p = (await pull(b, bCursor)).body;
    expect(p.list_removed.map((x: any) => x.list_id)).toEqual([listId]);
    expect((await push(b, [mk("task", t, listId, { notes: f("x", hl(50)) })])).body.results[0].error.code).toBe("forbidden");
    expect((await pull(b)).body.records).toEqual([]);
    const task_ = (await pull(a)).body.records.find((r: any) => r.id === t);
    expect(task_.fields.assignee_id.v).toBeNull();
    expect((await h.call("DELETE", `/lists/${listId}/members/${bob}`, undefined, a.access_token)).status).toBe(404);

    expect((await addMember(a, listId, bob)).status).toBe(204);
    expect((await pull(b)).body.records.some((r: any) => r.id === t)).toBe(true);
  });

  it("members may leave, the owner may not, members cannot remove others", async () => {
    const a = await h.login("alice"), b = await h.login("bob"), c = await h.login("carol");
    const listId = uid();
    await push(a, [list(listId)]);
    await addMember(a, listId, await meId(b));
    await addMember(a, listId, await meId(c));
    expect((await h.call("DELETE", `/lists/${listId}/members/${await meId(c)}`, undefined, b.access_token)).status).toBe(403);
    expect((await h.call("DELETE", `/lists/${listId}/members/${await meId(a)}`, undefined, a.access_token)).status).toBe(409);
    expect((await h.call("DELETE", `/lists/${listId}/members/${await meId(b)}`, undefined, b.access_token)).status).toBe(204);
  });

  it("a member may only reorder their own membership row", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const listId = uid();
    await push(a, [list(listId)]);
    await addMember(a, listId, await meId(b));
    const mineId = (await h.pool.query("select id from list_members where user_id=$1", [await meId(b)])).rows[0].id;
    const ownerRow = (await h.pool.query("select id from list_members where user_id=$1", [await meId(a)])).rows[0].id;
    const r = await push(b, [
      mk("list_member", mineId, listId, { position: f("zz", hl(60_000)) }), // beats the server-stamped HLC
      mk("list_member", ownerRow, listId, { position: f("zz", hl(60_000)) }),
      mk("list_member", mineId, listId, { role: f("owner", hl(6)) }),
      mk("list_member", mineId, listId, {}, hl(7)),
      mk("list_member", uid(), listId, { position: f("a", hl(1)) }),
    ]);
    expect(r.body.results.map((x: any) => x.error?.code ?? x.status)).toEqual(["applied", "forbidden", "validation", "forbidden", "forbidden"]);
  });

  describe("attachments", () => {
    const bytes = Buffer.from("hello attachment");
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const meta = (listId: string, taskId: string, id: string, over: any = {}) => mk("attachment", id, listId, {
      task_id: f(taskId, hl()), filename: f("my report ü.pdf", hl()), mime: f("application/pdf", hl()),
      size_bytes: f(bytes.length, hl()), sha256: f(sha(bytes), hl()), ...over,
    });
    const setupAtt = async () => {
      const a = await h.login("alice"), b = await h.login("bob"), c = await h.login("carol");
      const listId = uid(), t = uid(), id = uid();
      await push(a, [list(listId), task(listId, t), meta(listId, t, id)]);
      await addMember(a, listId, await meId(b));
      return { a, b, c, listId, t, id };
    };

    it("metadata syncs as pending without exposing the storage key; clients cannot set status", async () => {
      const { a, listId, t, id } = await setupAtt();
      const rec = (await pull(a)).body.records.find((r: any) => r.id === id);
      expect(rec.fields.status.v).toBe("pending");
      expect(JSON.stringify(rec)).not.toContain("storage");
      const r = await push(a, [
        meta(listId, t, uid(), { status: f("uploaded", hl()) }),
        meta(listId, t, uid(), { size_bytes: f(5000, hl()) }), // above the 1000 byte test limit
        meta(listId, uid(), uid()), // task not in list
      ]);
      expect(r.body.results.map((x: any) => x.error.code)).toEqual(["validation", "too_large", "validation"]);
    });

    it("upload verifies size and checksum, then members can download; strangers get 404", async () => {
      const { a, b, c, id } = await setupAtt();
      expect((await h.raw("PUT", `/attachments/${id}`, a.access_token, Buffer.from("too short"))).statusCode).toBe(422);
      expect((await h.raw("PUT", `/attachments/${id}`, a.access_token, Buffer.alloc(bytes.length, 1))).statusCode).toBe(422); // same size, wrong hash
      expect((await h.raw("PUT", `/attachments/${id}`, a.access_token, Buffer.alloc(bytes.length + 50, 1))).statusCode).toBe(422); // over declared size
      expect((await h.raw("GET", `/attachments/${id}`, a.access_token)).statusCode).toBe(404); // still pending
      expect((await h.raw("PUT", `/attachments/${id}`, c.access_token, bytes)).statusCode).toBe(404);

      expect((await h.raw("PUT", `/attachments/${id}`, b.access_token, bytes)).statusCode).toBe(204);
      expect((await h.raw("PUT", `/attachments/${id}`, b.access_token, bytes)).statusCode).toBe(204); // retry is a no-op
      expect((await pull(a)).body.records.find((r: any) => r.id === id).fields.status.v).toBe("uploaded");

      const dl = await h.raw("GET", `/attachments/${id}`, a.access_token);
      expect(dl.statusCode).toBe(200);
      expect(dl.rawPayload.equals(bytes)).toBe(true);
      expect(dl.headers["content-type"]).toBe("application/octet-stream");
      expect(dl.headers["x-content-type-options"]).toBe("nosniff");
      expect(dl.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''my%20report%20%C3%BC.pdf");
      expect((await h.raw("GET", `/attachments/${id}`, c.access_token)).statusCode).toBe(404);
    });

    it("over real HTTP: oversize body is drained and answered with 422, hard cap drops the connection", async () => {
      const { a, id } = await setupAtt();
      const base = await h.listen();
      const put = (body: Buffer) => fetch(`${base}/attachments/${id}`, {
        method: "PUT", body: new Uint8Array(body), headers: { authorization: `Bearer ${a.access_token}`, "content-type": "application/octet-stream" },
      });
      const r = await put(Buffer.alloc(bytes.length + 500, 1)); // declared size exceeded, below the 1000 byte cap
      expect(r.status).toBe(422);
      expect((await r.json()).code).toBe("size_mismatch");
      expect((await put(Buffer.alloc(5000, 1)).catch(() => ({ status: 413 }))).status).toBe(413); // above the cap
      expect((await put(bytes)).status).toBe(204); // server still healthy, correct upload works
    });

    it("loses access when removed from the list or when the attachment is deleted", async () => {
      const { a, b, listId, id } = await setupAtt();
      await h.raw("PUT", `/attachments/${id}`, a.access_token, bytes);
      expect((await h.raw("GET", `/attachments/${id}`, b.access_token)).statusCode).toBe(200);
      await h.call("DELETE", `/lists/${listId}/members/${await meId(b)}`, undefined, a.access_token);
      expect((await h.raw("GET", `/attachments/${id}`, b.access_token)).statusCode).toBe(404);
      await push(a, [mk("attachment", id, listId, {}, hl(100))]);
      expect((await h.raw("GET", `/attachments/${id}`, a.access_token)).statusCode).toBe(404);
    });
  });
});
