import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { f, setup, uid, url, waitFor, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0) => `${now + o}.0000.aaaa`;

describe.skipIf(!url)("administration", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const get = (s: Session, p: string) => h.call("GET", p, undefined, s.access_token);
  const patch = (s: Session, id: string, body: object) => h.call("PATCH", `/admin/users/${id}`, body, s.access_token);
  const meId = async (s: Session) => (await get(s, "/me")).body.id as string;
  const mk = (entity: string, id: string, list_id: string, fields: any) => ({ change_id: uid(), entity, id, list_id, fields });

  it("is for admins only", async () => {
    const admin = await h.login("alice"), user = await h.login("bob");
    for (const [m, p] of [["GET", "/admin/stats"], ["GET", "/admin/users"], ["GET", "/admin/devices"], ["POST", "/admin/push/check"], ["PATCH", `/admin/users/${uid()}`], ["DELETE", `/admin/devices/${uid()}`]]) {
      expect((await h.call(m as any, p!, m === "PATCH" ? { role: "user" } : undefined, user.access_token)).status).toBe(403);
      expect((await h.call(m as any, p!)).status).toBe(401);
    }
    expect((await get(admin, "/admin/users")).status).toBe(200);
  });

  it("reports stats, services and what is due for cleanup", async () => {
    const a = await h.login("alice");
    await h.login("bob");
    const listId = uid(), done = uid();
    await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [
      mk("list", listId, listId, { name: f("L", hl()), position: f("a", hl()) }),
      mk("task", uid(), listId, { title: f("open", hl()), position: f("a", hl()) }),
      mk("task", done, listId, { title: f("done", hl()), position: f("b", hl()), completed_at: f(new Date().toISOString(), hl()) }),
      mk("tag", uid(), listId, { name: f("old", hl()) }),
    ] }, a.access_token);
    await h.pool.query("update users set status='blocked' where display_name='bob'");
    await h.pool.query("update tags set deleted_at = now() - interval '10 days'");
    await h.pool.query("update tasks set deleted_at = now() - interval '40 days' where title='open'");

    const s = (await get(a, "/admin/stats")).body;
    expect(s).toMatchObject({ users: 2, users_active: 1, users_blocked: 1, tasks: 1, done_tasks: 1, attachments_bytes: 0, pending_purge: 1, version: "dev" });
    expect(s.services).toMatchObject({ api: "ok", database: "ok", idp: "ok" });
    expect(Math.abs(new Date(s.next_purge_at).getTime() - (Date.now() + 20 * 86400_000))).toBeLessThan(60_000);
    expect(s.last_sync.user).toBe("alice");
    expect(s.push).toMatchObject({ channels: { apns: "off", fcm: "off" }, down: [], relay: null, devices: { apns: 0, fcm: 0, unifiedpush: 0 } });
    expect(s.push.days).toHaveLength(30);
    expect(s.push.devices.none).toBe(2); // two signed-in iOS test devices without a push token
  });

  it("lists users with counts and changes role and status", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const listId = uid();
    await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [mk("list", listId, listId, { name: f("L", hl()), position: f("a", hl()) })] }, a.access_token);
    const users = (await get(a, "/admin/users")).body;
    expect(users.map((u: any) => [u.display_name, u.role, u.lists, u.devices])).toEqual([["alice", "admin", 1, 1], ["bob", "user", 0, 1]]);

    const bob = await meId(b);
    expect((await patch(a, bob, { role: "admin" })).body).toMatchObject({ role: "admin", status: "active" });
    expect((await get(b, "/admin/users")).status).toBe(200); // effective immediately
    expect((await patch(a, bob, { role: "user" })).body.role).toBe("user");
    expect((await get(b, "/admin/users")).status).toBe(403);
  });

  it("never lets the last active admin go away, and validates input", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const alice = await meId(a), bob = await meId(b);
    expect((await patch(a, alice, { role: "user" })).body.code).toBe("last_admin");
    expect((await patch(a, alice, { status: "blocked" })).status).toBe(409);
    await patch(a, bob, { role: "admin" });
    expect((await patch(b, alice, { status: "blocked" })).status).toBe(200); // another admin remains
    expect((await patch(b, bob, { role: "user" })).status).toBe(409); // now bob is the last one
    expect((await patch(b, bob, {})).status).toBe(400);
    expect((await patch(b, bob, { role: "root" })).status).toBe(400);
    expect((await patch(b, bob, { display_name: "x" })).status).toBe(400);
    expect((await patch(b, uid(), { role: "user" })).status).toBe(404);
  });

  it("a blocked user loses access at once, an unblocked one can sign in again", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const bob = await meId(b);
    expect((await get(b, "/me")).status).toBe(200);
    await patch(a, bob, { status: "blocked" });
    expect((await get(b, "/me")).status).toBe(401);
    expect((await h.call("POST", "/auth/refresh", { refresh_token: "x" })).status).toBe(401);
    await patch(a, bob, { status: "active" });
    expect((await h.login("bob")).access_token).toBeTruthy();
  });

  it("closes a blocked user's open event stream", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const base = await h.listen();
    const res = await fetch(`${base}/sync/events`, { headers: { authorization: `Bearer ${b.access_token}` } });
    let closed = false;
    const reader = res.body!.getReader();
    void (async () => { try { for (;;) { const r = await reader.read(); if (r.done) break; } } catch { /* reset */ } closed = true; })();
    await patch(a, await meId(b), { status: "blocked" });
    await waitFor(() => closed);
  });

  it("lists devices of everyone and revokes them", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const devs = (await get(a, "/admin/devices")).body;
    expect(devs.map((d: any) => d.user_display_name).sort()).toEqual(["alice", "bob"]);
    expect(devs[0]).toMatchObject({ push_provider: "none", platform: "ios" });
    expect(devs[0]).not.toHaveProperty("push_token");
    const del = await h.call("DELETE", `/admin/devices/${b.device_id}`, undefined, a.access_token);
    expect(del.status).toBe(204);
    expect((await get(b, "/me")).status).toBe(401);
    expect((await h.call("DELETE", `/admin/devices/${b.device_id}`, undefined, a.access_token)).status).toBe(404);
    expect((await get(a, "/admin/devices")).body).toHaveLength(1);
  });
});
