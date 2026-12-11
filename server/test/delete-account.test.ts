import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { f, setup, uid, url, type Session } from "./helpers.js";

// DELETE /me (D-069). Needs a real Postgres: set TEST_DATABASE_URL (see AGENTS.md); skipped otherwise.
let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0) => `${now + o}.0000.aaaa`;
const PW = "correct horse battery";

describe.skipIf(!url)("account deletion", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const call = (s: Session, m: string, p: string, body?: object) => h.call(m as any, p, body, s.access_token);
  const meId = async (s: Session) => (await call(s, "GET", "/me")).body.id as string;
  const push = (s: Session, changes: object[]) => call(s, "POST", "/sync/push", { device_id: s.device_id, changes });
  const mk = (entity: string, id: string, list_id: string, fields: any) => ({ change_id: uid(), entity, id, list_id, fields });
  const list = async (s: Session, name: string) => {
    const id = uid();
    await push(s, [mk("list", id, id, { name: f(name, hl()), position: f("a", hl()) })]);
    return id;
  };
  const share = (s: Session, listId: string, userId: string) => call(s, "POST", `/lists/${listId}/members`, { user_id: userId });
  const del = (s: Session, body?: object) => call(s, "DELETE", "/me", body);

  it("keeps the last admin", async () => {
    const a = await h.login("alice");
    expect((await del(a)).status).toBe(409);
    expect((await call(a, "GET", "/me")).status).toBe(200);
  });

  it("passes shared lists on, removes the rest and leaves other lists", async () => {
    const a = await h.login("alice"), b = await h.login("bob"), c = await h.login("carol"), d = await h.login("dave");
    const [bobId, carolId, daveId] = [await meId(b), await meId(c), await meId(d)];
    const shared = await list(b, "Shared"), solo = await list(b, "Solo"), hers = await list(a, "Hers");
    await share(b, shared, carolId);
    await h.pool.query("update list_members set joined_at = now() - interval '1 minute'"); // carol joined earlier than dave
    await share(b, shared, daveId);
    await share(a, hers, bobId);
    const assigned = uid(), soloTask = uid();
    await push(b, [
      mk("task", uid(), shared, { title: f("made by bob", hl()), position: f("a", hl()) }),
      mk("task", soloTask, solo, { title: f("private", hl()), position: f("a", hl()) }),
      mk("task", assigned, hers, { title: f("for bob", hl()), position: f("a", hl()), assignee_id: f(bobId, hl()) }),
    ]);

    expect((await del(b)).status).toBe(204);
    expect((await call(b, "GET", "/me")).status).toBe(401); // every device is signed out

    const owner = await h.pool.query("select owner_id from lists where id = $1", [shared]);
    expect(owner.rows[0].owner_id).toBe(carolId);
    const members = await h.pool.query("select user_id, role, deleted_at is not null as gone from list_members where list_id = $1 order by joined_at", [shared]);
    expect(members.rows.map((r) => [r.user_id, r.role, r.gone])).toEqual(expect.arrayContaining([[bobId, "owner", true], [carolId, "owner", false], [daveId, "member", false]]));
    expect((await h.pool.query("select count(*)::int as n from tasks where list_id = $1", [shared])).rows[0].n).toBe(1); // shared work stays

    expect((await h.pool.query("select count(*)::int as n from lists where id = $1", [solo])).rows[0].n).toBe(0);
    expect((await h.pool.query("select count(*)::int as n from tasks where id = $1", [soloTask])).rows[0].n).toBe(0);
    expect((await h.pool.query("select assignee_id from tasks where id = $1", [assigned])).rows[0].assignee_id).toBeNull();
    expect((await h.pool.query("select count(*)::int as n from list_removals where user_id = $1 and list_id = $2", [bobId, hers])).rows[0].n).toBe(1);

    // the new owner learns it by sync
    const pull = (await call(c, "GET", "/sync/pull?cursor=0&limit=500")).body;
    const mine = pull.records.find((r: any) => r.entity === "list_member" && r.fields.user_id?.v === carolId);
    expect(mine.fields.role.v).toBe("owner");

    const u = (await h.pool.query("select status, display_name, email, oidc_sub, password_hash from users where id = $1", [bobId])).rows[0];
    expect(u).toEqual({ status: "deleted", display_name: "Deleted account", email: null, oidc_sub: null, password_hash: null });
    expect((await call(a, "GET", "/admin/users")).body.map((x: any) => x.id)).not.toContain(bobId);
    expect((await call(a, "GET", "/admin/stats")).body.users).toBe(3);

    // the same identity signs in to a new, empty account
    const again = await h.login("bob");
    expect(await meId(again)).not.toBe(bobId);
    expect((await call(again, "GET", "/sync/pull?cursor=0&limit=500")).body.records).toEqual([]);
  });

  it("passes shared note collections on with the fields they use", async () => {
    await h.login("alice");
    const b = await h.login("bob"), c = await h.login("carol"), d = await h.login("dave");
    const [carolId, daveId] = [await meId(c), await meId(d)];
    const coll = uid(), solo = uid(), note = uid(), prop = uid();
    await call(b, "POST", "/notes/collections", { id: coll, name: "Shared", position: "a0" });
    await call(b, "POST", "/notes/collections", { id: solo, name: "Solo", position: "a1" });
    await call(b, "POST", "/notes/nodes", { id: note, collection_id: coll, parent_id: null, kind: "note", title: "N", position: "a0" });
    await call(b, "PUT", `/notes/collections/${coll}/members/${carolId}`, { role: "viewer" });
    await call(b, "PUT", `/notes/collections/${coll}/members/${daveId}`, { role: "editor" });
    expect((await call(b, "POST", "/notes/properties", { id: prop, name: "Status", type: "text", is_global: true, position: "a0" })).status).toBeLessThan(300);

    expect((await del(b)).status).toBe(204);
    expect((await h.pool.query("select owner_id from note_collections where id = $1", [coll])).rows[0].owner_id).toBe(daveId); // the editor first
    expect((await h.pool.query("select role from note_members where collection_id = $1 and user_id = $2", [coll, daveId])).rows[0].role).toBe("owner");
    expect((await h.pool.query("select count(*)::int as n from note_collections where id = $1", [solo])).rows[0].n).toBe(0);
    expect((await call(d, "GET", "/notes/tree")).body).toBeTruthy();
    const p = (await h.pool.query("select owner_id, is_global from note_properties where id = $1", [prop])).rows[0];
    expect(p).toEqual({ owner_id: daveId, is_global: false });
    expect((await h.pool.query("select collection_id from note_property_collections where property_id = $1", [prop])).rows.map((r) => r.collection_id)).toEqual([coll]);
  });

  it("asks a password account for its password", async () => {
    await h.login("alice");
    const b = await h.login("bob:bob@example.test");
    expect((await call(b, "POST", "/me/password", { new_password: PW })).status).toBe(204);
    expect((await del(b)).status).toBe(403);
    expect((await del(b, { password: "wrong password!" })).status).toBe(403);
    expect((await del(b, { password: PW })).status).toBe(204);
    expect((await h.call("POST", "/auth/login", { email: "bob@example.test", password: PW, device: { name: "T", platform: "ios", app_version: "1" } })).status).toBe(401);
  });
});
