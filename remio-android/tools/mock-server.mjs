// Throwaway mock of the remio API (health, auth/token, me, sync pull/push/events, members, archive) for emulator tests. Run: node tools/mock-server.mjs, adb reverse tcp:8099 tcp:8099.
// The app needs a temporary debug-only network security config that allows cleartext to localhost and a way to start a session without PocketID; neither is committed.
import http from "node:http";
const H = (n) => `${Date.now() - 1000}.${String(n).padStart(4, "0")}.srv`;
const f = (v, n = 0) => ({ v, hlc: H(n) });
const L1 = "0192a000-0000-7000-8000-000000000001", L2 = "0192a000-0000-7000-8000-000000000002";
const day = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
let seq = 0;
const rec = (entity, id, list_id, fields, extra = {}) => ({ entity, id, list_id, seq: ++seq, fields, deleted: null, ...extra });
const T = (i) => `0192a000-0000-7000-8000-0000000001${String(i).padStart(2, "0")}`;
const records = [
  rec("list", L1, L1, { name: f("Filip"), color: f("#0a84ff"), icon: f("user"), position: f("a0") }),
  rec("list", L2, L2, { name: f("Práce"), color: f("#34c759"), icon: f("briefcase"), position: f("a1") }),
  rec("list_member", "m1", L1, { user_id: f("u-test"), role: f("owner") }),
  rec("list_member", "m2", L2, { user_id: f("u-test"), role: f("owner") }),
  rec("list_member", "m3", L2, { user_id: f("u-jana"), role: f("member") }),
  rec("tag", "g1", L2, { name: f("software"), color: f("#af52de") }),
  rec("task", T(1), L1, { title: f("Zavolat zubaři"), notes: f("tel. v poznámce"), remind_date: f(day(0)), remind_time: f("23:30"), urgent: f(true), priority: f(3), position: f("a0"), created_by: f("u-test"), early_offset_min: f(30) }),
  rec("task", T(2), L2, { title: f("Odevzdat fakturu"), remind_date: f(day(1)), remind_time: f("16:00"), position: f("a0"), repeat_rule: f({ freq: "month", interval: 1, mode: "schedule", end: { type: "never" }, monthday: 1 }), assignee_id: f("u-jana"), created_by: f("u-jana") }),
  rec("task", T(3), L2, { title: f("Sub 1"), parent_id: f(T(2)), position: f("a0"), completed_at: f(new Date().toISOString()), completed_by: f("u-test") }),
  rec("task", T(4), L1, { title: f("Bez data"), position: f("a1"), flagged: f(true), priority: f(1) }),
  rec("task", T(5), L1, { title: f("Dárek"), remind_date: f(day(3)), position: f("a2"), repeat_rule: f({ freq: "week", interval: 2, weekdays: [1, 3], mode: "completion", end: { type: "count", count: 4 } }) }),
  rec("task_tag", "tt1", L2, { task_id: f(T(2)), tag_id: f("g1") }),
  rec("attachment", "a1", L1, { task_id: f(T(4)), filename: f("foto.jpg"), mime: f("image/jpeg"), size_bytes: f(2400000), sha256: f("ab"), status: f("uploaded") }),
  rec("completion", "c1", L2, { task_id: f(T(2)), occurrence_date: f(day(-30)) }),
];
let served = false;
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); const p = u.pathname.replace("/api/v1", "");
  const json = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  console.log(req.method, req.url);
  if (p === "/auth/token") { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => json({ access_token: "acc-1", refresh_token: "ref-1", expires_in: 900, device_id: "dev-test", server_hlc: H(1) })); return; }
  if (p === "/me") return json({ id: "u-test", display_name: "Test", role: "admin", device_id: "dev-test", prefs: { all_day_time: "09:00", notify_assigned: true, locale: "cs" } });
  if (p === "/sync/pull") { const r = served ? [] : records; served = true; return json({ records: r, list_removed: [], next_cursor: seq, has_more: false, server_hlc: H(1) }); }
  if (p === "/sync/push") { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { const j = JSON.parse(b); json({ results: j.changes.map((c) => ({ change_id: c.change_id, status: "applied" })), server_hlc: H(2) }); }); return; }
  if (p === "/sync/events") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`retry: 5000\n\nevent: seq\ndata: {"seq":${seq}}\n\n`); return; }
  if (p.endsWith("/members")) return json([{ user_id: "u-test", display_name: "Test", role: "owner" }, { user_id: "u-jana", display_name: "Jana", role: "member" }]);
  if (p === "/archive") return json({ records: [], has_more: false });
  if (p === "/health") return json({ version: "mock" });
  json({ code: "not_found" }, 404);
}).listen(8099, "0.0.0.0", () => console.log("mock on 8099"));
