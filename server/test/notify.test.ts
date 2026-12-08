import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signAccess } from "../src/lib/tokens.js";
import { f, fakePusher, setup, uid, url, waitFor, type Session } from "./helpers.js";

const now = Date.now();
const hl = (o = 0) => `${now + o}.0000.aaaa`;
const GAP = 300;

describe.skipIf(!url)("notifications and SSE", () => {
  const pusher = fakePusher();
  let h: Awaited<ReturnType<typeof setup>>;
  let base: string;
  beforeAll(async () => { h = await setup({ pusher, config: { PUSH_MIN_GAP_MS: GAP } }); base = await h.listen(); });
  beforeEach(async () => { await h.reset(); pusher.calls.length = 0; pusher.results.clear(); });
  afterEach(() => new Promise((r) => setTimeout(r, GAP + 50))); // let throttle timers of the previous test fire
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const mk = (entity: string, id: string, list_id: string, fields: any) => ({ change_id: uid(), entity, id, list_id, fields });
  const list = (id: string) => mk("list", id, id, { name: f("L", hl()), position: f("a", hl()) });
  const task = (listId: string, id = uid(), extra: any = {}) => mk("task", id, listId, { title: f("T", hl()), position: f("a", hl()), ...extra });
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const register = (s: Session, token: string, provider = "apns") =>
    h.call("PUT", `/me/devices/${s.device_id}/push-token`, { provider, token }, s.access_token);
  const share = async (owner: Session, listId: string, other: Session) =>
    h.call("POST", `/lists/${listId}/members`, { user_id: await meId(other) }, owner.access_token);
  const T = (c: string) => c.repeat(64);

  // minimal SSE reader over real HTTP
  const stream = async (token: string) => {
    const ctl = new AbortController();
    const res = await fetch(`${base}/sync/events`, { headers: { authorization: `Bearer ${token}` }, signal: ctl.signal });
    let text = "", closed = false;
    if (res.body) {
      const reader = res.body.getReader();
      void (async () => {
        try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* aborted */ }
        closed = true;
      })();
    }
    return { res, text: () => text, closed: () => closed, stop: () => ctl.abort() };
  };

  it("silent push goes to the user's other devices and to members, never to the origin, and carries no data", async () => {
    const a1 = await h.login("alice"), a2 = await h.login("alice"), b = await h.login("bob"), c = await h.login("carol");
    await register(a1, T("a")); await register(a2, T("b")); await register(b, T("c")); await register(c, T("d"));
    const listId = uid();
    await push(a1, [list(listId)]);
    await share(a1, listId, b);
    pusher.calls.length = 0;
    await new Promise((r) => setTimeout(r, GAP + 50));
    pusher.calls.length = 0;

    await push(a1, [task(listId)]);
    await waitFor(() => pusher.calls.length >= 2);
    await new Promise((r) => setTimeout(r, 100));
    expect(pusher.calls.map((x) => x.token).sort()).toEqual([T("b"), T("c")]); // a2 and bob; not a1 (origin), not carol (stranger)
    expect(pusher.calls.every((x) => JSON.stringify(x.kind) === '{"type":"sync"}')).toBe(true);
  });

  it("a device with a live SSE stream gets the hint instead of a push", async () => {
    const a1 = await h.login("alice"), a2 = await h.login("alice");
    await register(a2, T("b"));
    const s = await stream(a2.access_token);
    expect(s.res.headers.get("content-type")).toContain("text/event-stream");
    await waitFor(() => s.text().includes("event: seq")); // initial catch-up hint
    const before = s.text().split("event: seq").length;
    await push(a1, [list(uid())]);
    await waitFor(() => s.text().split("event: seq").length > before);
    expect(s.text()).toMatch(/data: \{"seq":\d+\}/);
    expect(pusher.calls).toHaveLength(0);
    s.stop();
  });

  it("throttles silent pushes per device and collapses the burst into one trailing push", async () => {
    const a1 = await h.login("alice"), a2 = await h.login("alice");
    await register(a2, T("b"));
    const listId = uid();
    await push(a1, [list(listId)]);
    await new Promise((r) => setTimeout(r, GAP + 50));
    pusher.calls.length = 0;
    for (let i = 0; i < 6; i++) await push(a1, [task(listId)]);
    await waitFor(() => pusher.calls.length >= 1);
    await new Promise((r) => setTimeout(r, GAP + 150));
    expect(pusher.calls.length).toBe(2); // one immediately, one trailing
  });

  it("assignment sends one generic localized alert to the assignee only; opt-out and self-assign are silent", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    await register(a, T("a")); await register(b, T("b"));
    const listId = uid(), t = uid(), bob = await meId(b), alice = await meId(a);
    await push(a, [list(listId), task(listId, t)]);
    await share(a, listId, b);
    await new Promise((r) => setTimeout(r, GAP + 50));
    const alerts = () => pusher.calls.filter((x) => x.kind.type === "assigned");

    pusher.calls.length = 0;
    await push(a, [mk("task", t, listId, { assignee_id: f(bob, hl(10)) })]);
    await waitFor(() => alerts().length === 1);
    expect(alerts()[0]).toMatchObject({ token: T("b"), kind: { title: "Nový úkol", body: "Byl ti přiřazen úkol." } });
    expect(JSON.stringify(alerts()[0])).not.toContain(t); // nothing identifying the task

    await h.call("PATCH", "/me", { locale: "en" }, b.access_token);
    pusher.calls.length = 0;
    await push(a, [mk("task", t, listId, { assignee_id: f(null, hl(20)) }), mk("task", t, listId, { assignee_id: f(bob, hl(30)) })]);
    await waitFor(() => alerts().length === 1);
    expect(alerts()[0]!.kind.title).toBe("New task");

    await h.call("PATCH", "/me", { notify_assigned: false }, b.access_token);
    pusher.calls.length = 0;
    await push(a, [mk("task", t, listId, { assignee_id: f(alice, hl(40)) }), mk("task", t, listId, { assignee_id: f(bob, hl(50)) })]);
    await new Promise((r) => setTimeout(r, 150));
    expect(alerts()).toHaveLength(0);
  });

  it("an unregistered token is forgotten", async () => {
    const a1 = await h.login("alice"), a2 = await h.login("alice");
    await register(a2, T("b"));
    pusher.results.set(T("b"), "invalid");
    await push(a1, [list(uid())]);
    await waitFor(async () => (await h.pool.query("select push_token from devices where id=$1", [a2.device_id])).rows[0].push_token === null);
  });

  it("adding and removing a member notifies that member's devices", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    await register(b, T("c"));
    const listId = uid();
    await push(a, [list(listId)]);
    await share(a, listId, b);
    await waitFor(() => pusher.calls.length === 1);
    await new Promise((r) => setTimeout(r, GAP + 50));
    pusher.calls.length = 0;
    await h.call("DELETE", `/lists/${listId}/members/${await meId(b)}`, undefined, a.access_token);
    await waitFor(() => pusher.calls.length === 1); // bob must learn about list_removed although he is no longer a member
    expect(pusher.calls[0]!.token).toBe(T("c"));
  });

  it("rejects bad push tokens at registration", async () => {
    const a = await h.login("alice");
    expect((await register(a, "../../x")).status).toBe(400);
    expect((await register(a, "short", "fcm")).status).toBe(400);
    expect((await register(a, "fcm_token:APA91b-ok".padEnd(30, "x"), "fcm")).status).toBe(204);
  });

  describe("SSE stream", () => {
    it("requires authentication", async () => {
      expect((await fetch(`${base}/sync/events`)).status).toBe(401);
    });
    it("two tabs of one device each keep their stream and both hear about a change", async () => {
      const a = await h.login("alice");
      const s1 = await stream(a.access_token);
      await waitFor(() => s1.text().includes("event: seq"));
      const s2 = await stream(a.access_token);
      await waitFor(() => s2.text().includes("event: seq"));
      const hints = (s: typeof s1) => s.text().split("event: seq").length - 1;
      const id = uid();
      await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [{ change_id: uid(), entity: "list", id, list_id: id, fields: { name: f("L", `${Date.now()}.0001.d`), position: f("a0", `${Date.now()}.0001.d`) } }] }, a.access_token);
      await waitFor(() => hints(s1) === 2 && hints(s2) === 2);
      expect(s1.closed() || s2.closed()).toBe(false);
      s1.stop(); s2.stop();
    });
    it("closes on logout", async () => {
      const a = await h.login("alice");
      const s = await stream(a.access_token);
      await waitFor(() => s.text().includes("event: seq"));
      await h.call("POST", "/auth/logout", undefined, a.access_token);
      await waitFor(() => s.closed());
    });
    it("closes when the access token expires so the client reconnects with a fresh one", async () => {
      const a = await h.login("alice");
      const userId = await meId(a);
      const shortLived = signAccess("k".repeat(32), userId, a.device_id, Date.now() - 900_000 + 1200); // expires in ~1.2 s
      const s = await stream(shortLived);
      await waitFor(() => s.text().includes("event: seq"));
      expect(s.closed()).toBe(false);
      await waitFor(() => s.closed(), 4000);
    });
  });
});
