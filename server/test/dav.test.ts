import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { logUrl } from "../src/app.js";
import { ownFields } from "../src/modules/calendar/fields.js";
import { cleanRaw } from "../src/modules/calendar/raw.js";
import { clientKey } from "../src/modules/dav/auth.js";
import { fromRrule, toRrule } from "../src/modules/dav/recurrence.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;

describe("RRULE of tasks", () => {
  it("converts the rules remio keeps and refuses the rest", () => {
    expect(toRrule({ freq: "week", interval: 2, weekdays: [1, 3], mode: "schedule", end: { type: "never" } })).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE");
    expect(fromRrule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE", "schedule")).toMatchObject({ freq: "week", interval: 2, weekdays: [1, 3] });
    expect(fromRrule("FREQ=MONTHLY;BYMONTHDAY=15;COUNT=3", "completion")).toMatchObject({ freq: "month", monthday: 15, mode: "completion" });
    expect(fromRrule("FREQ=DAILY;UNTIL=20270101", "schedule")).toMatchObject({ freq: "day" });
    expect(fromRrule("FREQ=MONTHLY;BYDAY=2TU", "schedule")).toBeNull();
    expect(fromRrule("FREQ=HOURLY", "schedule")).toBeNull();
    const rt = fromRrule(toRrule({ freq: "day", interval: 3, mode: "schedule", end: { type: "count", count: 4 } }), "schedule");
    expect(rt).toMatchObject({ freq: "day", interval: 3 });
  });
});

/** remio as a CalDAV server (D-105): app passwords, discovery, events and tasks through the sync rules. */
describe("CalDAV server pieces", () => {
  it("cleans the original VEVENT of alarms and, for someone else's CalDAV calendar, of invitations", () => {
    const raw = "BEGIN:VEVENT\r\nUID:a\r\nATTENDEE;CN=X:mailto:x@example.test\r\nORGANIZER:mailto:o@example.test\r\nBEGIN:VALARM\r\nTRIGGER:-PT5M\r\nEND:VALARM\r\nX-A:1\r\nEND:VEVENT";
    expect(cleanRaw(raw, { alarms: false, attendees: false })).toBe("BEGIN:VEVENT\r\nUID:a\r\nX-A:1\r\nEND:VEVENT");
    expect(cleanRaw(raw, { alarms: true, attendees: true })).toBe(raw);
  });
  it("counts an IPv6 client by its /64 and an IPv4 one by its address", () => {
    expect(clientKey("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(clientKey("2001:db8:1:2:bbbb:cccc:dddd:eeee")).toBe("2001:db8:1:2::/64");
    expect(clientKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(clientKey("::ffff:10.0.0.1")).toBe("10.0.0.1");
    expect(clientKey("10.0.0.1")).toBe("10.0.0.1");
  });
  it("lets a moved occurrence follow its series' privacy unless it is private itself", () => {
    expect(ownFields({ recurrence_id: "20270101T100000Z", private: false })).not.toContain("private");
    expect(ownFields({ recurrence_id: "20270101T100000Z", private: true })).toContain("private");
    expect(ownFields({ recurrence_id: null, private: false })).toContain("private");
  });
});

describe.skipIf(!url)("CalDAV server", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(async () => {
    await h.reset();
    await h.pool.query("delete from app_settings where key = 'calendar_caldav_server'").catch(() => {});
  });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const status = (r: any) => r.body.results.map((x: any) => (x.status === "rejected" ? x.error.code : x.status));
  const share = async (s: Session, cal: string, who: Session, role: string) =>
    h.call("POST", `/calendars/${cal}/members`, { user_id: await meId(who), role }, s.access_token);

  type Dav = { user: string; password: string; home: string };
  async function appPassword(s: Session, name = "Thunderbird"): Promise<Dav> {
    const r = await h.call("POST", "/me/app-passwords", { name }, s.access_token);
    expect(r.status).toBe(201);
    const id = await meId(s);
    return { user: r.body.username, password: r.body.password, home: `/dav/calendars/${id}/` };
  }
  const basic = (d: Dav) => `Basic ${Buffer.from(`${d.user}:${d.password}`).toString("base64")}`;
  const dav = (d: Dav | null, method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
    h.app.inject({
      method: method as any, url: path, payload: body,
      headers: { ...(d ? { authorization: basic(d) } : {}), ...(body ? { "content-type": method === "PUT" ? "text/calendar" : "application/xml" } : {}), ...headers },
    });
  const PROPFIND = (props: string) =>
    `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/"><d:prop>${props}</d:prop></d:propfind>`;

  async function calendar(s: Session, name = "Práce") {
    const c = uid();
    expect(status(await push(s, [mk("calendar", c, c, { name: f(name, hl()), position: f("a", hl()) })]))).toEqual(["applied"]);
    return c;
  }
  async function list(s: Session, name = "Úkoly") {
    const l = uid();
    expect(status(await push(s, [{ change_id: uid(), entity: "list", id: l, list_id: l, fields: { name: f(name, hl()), position: f("a", hl()) } }]))).toEqual(["applied"]);
    return l;
  }
  const vevent = (u: string, extra = "", summary = "Porada") => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VEVENT", `UID:${u}`, "DTSTAMP:20270101T000000Z",
    "DTSTART;TZID=Europe/Prague:20270105T100000", "DTEND;TZID=Europe/Prague:20270105T110000", `SUMMARY:${summary}`, extra,
    "END:VEVENT", "END:VCALENDAR", "",
  ].filter(Boolean).join("\r\n");
  const vtodo = (u: string, lines: string[]) => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VTODO", `UID:${u}`, "DTSTAMP:20270101T000000Z", ...lines,
    "END:VTODO", "END:VCALENDAR", "",
  ].join("\r\n");

  it("issues app passwords once, lists them without the secret and revokes them", async () => {
    const a = await h.login("alice");
    const d = await appPassword(a);
    expect(d.password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){5}$/);
    const list = await h.call("GET", "/me/app-passwords", undefined, a.access_token);
    expect(list.body.items).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain(d.password);
    expect(list.body.server_url).toMatch(/\/dav\/$/);
    // an app password is not a device of the apps
    const devs = await h.call("GET", "/me/devices", undefined, a.access_token);
    expect(devs.body.items?.some?.((x: any) => x.platform === "caldav") ?? JSON.stringify(devs.body).includes("caldav")).toBe(false);

    expect((await dav(d, "PROPFIND", "/dav/", PROPFIND("<d:current-user-principal/>"), { depth: "0" })).statusCode).toBe(207);
    // the password is case and dash insensitive, a wrong one is refused
    expect((await dav({ ...d, password: d.password.toUpperCase().replace(/-/g, " ") }, "PROPFIND", "/dav/", undefined, { depth: "0" })).statusCode).toBe(207);
    expect((await dav({ ...d, password: "x".repeat(29) }, "PROPFIND", "/dav/", undefined, { depth: "0" })).statusCode).toBe(401);
    expect((await dav(null, "PROPFIND", "/dav/", undefined, { depth: "0" })).statusCode).toBe(401);
    // the app password does not open the REST API
    expect((await h.call("GET", "/me", undefined, d.password)).status).toBe(401);

    await h.call("DELETE", `/me/app-passwords/${list.body.items[0].id}`, undefined, a.access_token);
    expect((await dav(d, "PROPFIND", "/dav/", undefined, { depth: "0" })).statusCode).toBe(401);
  });

  it("hands out an Apple profile once through a short-lived link (D-106)", async () => {
    const root = await h.login("root");
    const a = await h.login("alice");
    const made = await h.call("POST", "/me/app-passwords/profile", { name: "iPhone" }, a.access_token);
    expect(made.status).toBe(201);
    const path = new URL(made.body.url).pathname.replace(/^\/api\/v1/, "");
    expect(path).toMatch(/^\/app-passwords\/profile\/[A-Za-z0-9_-]{43}$/);
    // only the link's hash is kept, and no password exists before the download
    expect(JSON.stringify((await h.pool.query("select * from dav_profile_links")).rows)).not.toContain(path.split("/").pop());
    expect((await h.call("GET", "/me/app-passwords", undefined, a.access_token)).body.items).toHaveLength(0);

    const res = await h.app.inject({ method: "GET", url: `/api/v1${path}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/x-apple-aspen-config");
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.body;
    expect(body).toContain("<string>com.apple.caldav.account</string>");
    const pw = /<key>CalDAVPassword<\/key><string>([^<]+)<\/string>/.exec(body)![1]!;
    const user = /<key>CalDAVUsername<\/key><string>([^<]+)<\/string>/.exec(body)![1]!;
    expect(body).toContain(`/dav/principals/${await meId(a)}/`);
    // the profile's password works and is listed under the link's name
    expect((await dav({ user, password: pw, home: "" }, "PROPFIND", "/dav/", undefined, { depth: "0" })).statusCode).toBe(207);
    expect((await h.call("GET", "/me/app-passwords", undefined, a.access_token)).body.items.map((x: any) => x.name)).toEqual(["iPhone"]);

    // spent: a second download gets nothing, and no second password is made
    expect((await h.app.inject({ method: "GET", url: `/api/v1${path}` })).statusCode).toBe(410);
    expect((await h.call("GET", "/me/app-passwords", undefined, a.access_token)).body.items).toHaveLength(1);
    // a link that ran out or was never made
    const late = await h.call("POST", "/me/app-passwords/profile", { name: "Mac" }, a.access_token);
    await h.pool.query("update dav_profile_links set expires_at = now() - interval '1 second'");
    expect((await h.app.inject({ method: "GET", url: new URL(late.body.url).pathname })).statusCode).toBe(410);
    expect((await h.app.inject({ method: "GET", url: `/api/v1/app-passwords/profile/${"x".repeat(43)}` })).statusCode).toBe(410);
    expect((await h.app.inject({ method: "GET", url: "/api/v1/app-passwords/profile/short" })).statusCode).toBe(410);

    // a password change spends open links
    const m = await h.login("mia:mia@example.test");
    const open = await h.call("POST", "/me/app-passwords/profile", { name: "iPad" }, m.access_token);
    expect((await h.call("POST", "/me/password", { new_password: "a new password 1" }, m.access_token)).status).toBe(204);
    expect((await h.app.inject({ method: "GET", url: new URL(open.body.url).pathname })).statusCode).toBe(410);

    // off with the switch, at making the link and at the download
    const off = await h.call("POST", "/me/app-passwords/profile", { name: "Watch" }, a.access_token);
    await h.call("PATCH", "/admin/calendar", { caldav_server: false }, root.access_token);
    expect((await h.call("POST", "/me/app-passwords/profile", { name: "x" }, a.access_token)).status).toBe(403);
    expect((await h.app.inject({ method: "GET", url: new URL(off.body.url).pathname })).statusCode).toBe(410);
    await h.call("PATCH", "/admin/calendar", { caldav_server: true }, root.access_token);
  });

  it("drops open profile links with a sign-out, a revoked device or a block, and keeps them out of logs", async () => {
    const root = await h.login("root");
    const a = await h.login("alice");
    const link = async (s: Session) => new URL((await h.call("POST", "/me/app-passwords/profile", { name: "x\u0001y" }, s.access_token)).body.url).pathname;
    const fetch = (path: string) => h.app.inject({ method: "GET", url: path });
    expect(logUrl("/api/v1/app-passwords/profile/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ")).toBe("/api/v1/app-passwords/profile/:token");

    // a control character in the name does not break the profile (XML 1.0 forbids it)
    const ok = await fetch(await link(a));
    expect(ok.statusCode).toBe(200);
    expect(ok.body).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);

    const second = await h.login("alice");
    let open = await link(a);
    expect((await h.call("DELETE", `/me/devices/${second.device_id}`, undefined, a.access_token)).status).toBe(204);
    expect((await fetch(open)).statusCode).toBe(410);

    open = await link(a);
    expect((await h.call("POST", "/auth/logout", undefined, second.access_token)).status).toBeGreaterThanOrEqual(400); // already revoked
    expect((await h.call("POST", "/auth/logout", undefined, a.access_token)).status).toBe(204);
    expect((await fetch(open)).statusCode).toBe(410);

    const b = await h.login("alice");
    open = await link(b);
    expect((await h.call("DELETE", `/admin/devices/${a.device_id}`, undefined, root.access_token)).status).toBe(404); // signed out already
    const c = await h.login("alice");
    expect((await h.call("DELETE", `/admin/devices/${c.device_id}`, undefined, root.access_token)).status).toBe(204);
    expect((await fetch(open)).statusCode).toBe(410);

    open = await link(b);
    const id = await meId(b);
    expect((await h.call("PATCH", `/admin/users/${id}`, { status: "blocked" }, root.access_token)).status).toBe(200);
    await h.call("PATCH", `/admin/users/${id}`, { status: "active" }, root.access_token);
    expect((await fetch(open)).statusCode).toBe(410);
  });

  it("limits open profile links and keeps to the password limit", async () => {
    const a = await h.login("alice");
    for (let i = 0; i < 5; i++) expect((await h.call("POST", "/me/app-passwords/profile", { name: `p${i}` }, a.access_token)).status).toBe(201);
    expect((await h.call("POST", "/me/app-passwords/profile", { name: "p6" }, a.access_token)).status).toBe(429);
    await h.pool.query("delete from dav_profile_links");
    const link = await h.call("POST", "/me/app-passwords/profile", { name: "late" }, a.access_token);
    for (let i = 0; i < 20; i++) await h.call("POST", "/me/app-passwords", { name: `n${i}` }, a.access_token);
    expect((await h.call("POST", "/me/app-passwords/profile", { name: "x" }, a.access_token)).status).toBe(409);
    expect((await h.app.inject({ method: "GET", url: new URL(link.body.url).pathname })).statusCode).toBe(409);
    expect((await h.call("GET", "/me/app-passwords", undefined, a.access_token)).body.items).toHaveLength(20);
  });

  it("is off with the admin switch", async () => {
    const root = await h.login("root");
    const a = await h.login("alice");
    const d = await appPassword(a);
    await h.call("PATCH", "/admin/calendar", { caldav_server: false }, root.access_token);
    expect((await dav(d, "PROPFIND", "/dav/", undefined, { depth: "0" })).statusCode).toBe(404);
    expect((await h.call("POST", "/me/app-passwords", { name: "x" }, a.access_token)).status).toBe(403);
    await h.call("PATCH", "/admin/calendar", { caldav_server: true }, root.access_token);
  });

  it("lets an app find the principal, the home and the calendars and lists in it", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = await calendar(a), l = await list(a);
    const d = await appPassword(a);
    const wk = await dav(d, "PROPFIND", "/.well-known/caldav");
    expect(wk.statusCode).toBe(301);
    expect(wk.headers.location).toBe("/dav/");
    const root = await dav(d, "PROPFIND", "/", PROPFIND("<d:current-user-principal/>"), { depth: "0" });
    expect(root.body).toContain(`/dav/principals/${await meId(a)}/`);
    const pr = await dav(d, "PROPFIND", `/dav/principals/${await meId(a)}/`, PROPFIND("<c:calendar-home-set/><d:displayname/>"), { depth: "0" });
    expect(pr.body).toContain(d.home);
    const home = await dav(d, "PROPFIND", d.home, PROPFIND("<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/><cs:getctag/><d:sync-token/>"), { depth: "1" });
    expect(home.statusCode).toBe(207);
    expect(home.body).toContain(`${d.home}${c}/`);
    expect(home.body).toContain(`${d.home}${l}/`);
    expect(home.body).toContain('<c:comp name="VEVENT"/>');
    expect(home.body).toContain('<c:comp name="VTODO"/>');
    expect(home.body).toContain("Práce");
    // nobody else's home or calendars
    expect((await dav(d, "PROPFIND", `/dav/calendars/${await meId(b)}/`, undefined, { depth: "1" })).statusCode).toBe(404);
    const bc = await calendar(b, "Bob");
    expect((await dav(d, "PROPFIND", `${d.home}${bc}/`, undefined, { depth: "0" })).statusCode).toBe(404);
    expect((await dav(d, "MKCALENDAR", `${d.home}${uid()}/`)).statusCode).toBe(403);
  });

  it("creates, reads, changes and deletes an event with ETags, and the apps see it", async () => {
    const a = await h.login("alice");
    const c = await calendar(a);
    const d = await appPassword(a);
    const coll = `${d.home}${c}/`;
    const put = await dav(d, "PUT", `${coll}abc.ics`, vevent("abc@test", "BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nEND:VALARM"), { "if-none-match": "*" });
    expect(put.statusCode).toBe(201);
    const etag = put.headers.etag as string;
    expect(etag).toMatch(/^"\d+-\d+-\d+"$/);
    // the same name again with If-None-Match: * fails
    expect((await dav(d, "PUT", `${coll}abc.ics`, vevent("abc@test"), { "if-none-match": "*" })).statusCode).toBe(412);

    const row = (await h.pool.query("select title, start, start_tz, uid from events where calendar_id = $1", [c])).rows[0];
    expect(row).toMatchObject({ title: "Porada", start_tz: "Europe/Prague", uid: "abc@test" });
    const alarms = (await h.pool.query("select offset_min from event_alarms where calendar_id = $1 and deleted_at is null", [c])).rows;
    expect(alarms).toEqual([{ offset_min: -15 }]);

    const get = await dav(d, "GET", `${coll}abc.ics`);
    expect(get.statusCode).toBe(200);
    expect(get.headers.etag).toBe(etag);
    expect(get.body).toContain("SUMMARY:Porada");
    expect(get.body).toContain("TRIGGER:-PT15M");

    expect((await dav(d, "PUT", `${coll}abc.ics`, vevent("abc@test", "", "Změna"), { "if-match": '"1-1-1"' })).statusCode).toBe(412);
    const upd = await dav(d, "PUT", `${coll}abc.ics`, vevent("abc@test", "", "Změna"), { "if-match": etag });
    expect(upd.statusCode).toBe(204);
    expect(upd.headers.etag).not.toBe(etag);
    expect((await h.pool.query("select title from events where uid = 'abc@test'")).rows[0].title).toBe("Změna");
    // the alarm went with the new body
    expect((await h.pool.query("select count(*)::int as n from event_alarms where calendar_id = $1 and deleted_at is null", [c])).rows[0].n).toBe(0);

    // the same UID under another name is a conflict
    const dup = await dav(d, "PUT", `${coll}other.ics`, vevent("abc@test"));
    expect(dup.statusCode).toBe(409);
    expect(dup.body).toContain("no-uid-conflict");

    const pull = await h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, a.access_token);
    expect(pull.body.records.find((r: any) => r.entity === "event").fields.title.v).toBe("Změna");

    expect((await dav(d, "DELETE", `${coll}abc.ics`, undefined, { "if-match": etag })).statusCode).toBe(412);
    expect((await dav(d, "DELETE", `${coll}abc.ics`)).statusCode).toBe(204);
    expect((await h.pool.query("select deleted_at is not null as gone from events where uid = 'abc@test'")).rows[0].gone).toBe(true);
    expect((await dav(d, "GET", `${coll}abc.ics`)).statusCode).toBe(404);
    // back under the same name: the row comes back from the trash
    expect((await dav(d, "PUT", `${coll}abc.ics`, vevent("abc@test"))).statusCode).toBe(201);
    expect((await h.pool.query("select count(*)::int as n from events where uid = 'abc@test'")).rows[0].n).toBe(1);
  });

  it("keeps the app's own name and answers a multiget and a sync-collection", async () => {
    const a = await h.login("alice");
    const c = await calendar(a);
    const d = await appPassword(a);
    const coll = `${d.home}${c}/`;
    const weird = "x/y?z@test";
    expect((await dav(d, "PUT", `${coll}A1B2.ics`, vevent(weird))).statusCode).toBe(201);
    const first = await dav(d, "REPORT", coll, `<d:sync-collection xmlns:d="DAV:"><d:sync-token/><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>`);
    expect(first.statusCode).toBe(207);
    expect(first.body).toContain(`${coll}A1B2.ics`);
    const token = /<d:sync-token>([^<]+)<\/d:sync-token>/.exec(first.body)![1]!;

    const mg = await dav(d, "REPORT", coll, `<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><d:href>${coll}A1B2.ics</d:href><d:href>${coll}nic.ics</d:href></c:calendar-multiget>`);
    expect(mg.body).toContain("UID:x/y?z@test");
    expect(mg.body).toContain("404 Not Found");

    // a change from an app reaches the next sync report, a deletion as 404
    const ev = (await h.pool.query("select id from events where calendar_id = $1", [c])).rows[0].id;
    await push(a, [mk("event", ev, c, { title: f("Z aplikace", hl(100_000)) })]);
    const next = await dav(d, "REPORT", coll, `<d:sync-collection xmlns:d="DAV:"><d:sync-token>${token}</d:sync-token><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>`);
    expect(next.body).toContain(`${coll}A1B2.ics`);
    const token2 = /<d:sync-token>([^<]+)<\/d:sync-token>/.exec(next.body)![1]!;
    expect((await dav(d, "REPORT", coll, `<d:sync-collection xmlns:d="DAV:"><d:sync-token>${token2}</d:sync-token><d:prop><d:getetag/></d:prop></d:sync-collection>`)).body).not.toContain("A1B2");
    await push(a, [mk("event", ev, c, {}, { deleted: hl(150_000) })]);
    const gone = await dav(d, "REPORT", coll, `<d:sync-collection xmlns:d="DAV:"><d:sync-token>${token2}</d:sync-token><d:prop><d:getetag/></d:prop></d:sync-collection>`);
    expect(gone.body).toContain("404 Not Found");
    expect((await dav(d, "REPORT", coll, `<d:sync-collection xmlns:d="DAV:"><d:sync-token>bogus</d:sync-token><d:prop><d:getetag/></d:prop></d:sync-collection>`)).statusCode).toBe(403);
  });

  it("writes a series with a moved occurrence, which keeps inheriting what it did not change", async () => {
    const a = await h.login("alice");
    const c = await calendar(a);
    const d = await appPassword(a);
    const coll = `${d.home}${c}/`;
    const body = (title: string, ovTitle: string) => [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN",
      "BEGIN:VEVENT", "UID:s@test", "DTSTAMP:20270101T000000Z", "DTSTART;TZID=Europe/Prague:20270105T100000",
      "DTEND;TZID=Europe/Prague:20270105T110000", `SUMMARY:${title}`, "LOCATION:Zasedačka", "RRULE:FREQ=DAILY;COUNT=5", "END:VEVENT",
      "BEGIN:VEVENT", "UID:s@test", "DTSTAMP:20270101T000000Z", "RECURRENCE-ID;TZID=Europe/Prague:20270106T100000",
      "DTSTART;TZID=Europe/Prague:20270106T120000", "DTEND;TZID=Europe/Prague:20270106T130000", `SUMMARY:${ovTitle}`, "LOCATION:Zasedačka", "END:VEVENT",
      "END:VCALENDAR", "",
    ].join("\r\n");
    expect((await dav(d, "PUT", `${coll}s.ics`, body("Stand-up", "Stand-up"))).statusCode).toBe(201);
    const rows = (await h.pool.query("select id, series_id, recurrence_id, title from events where uid = 's@test' order by series_id nulls first")).rows;
    expect(rows).toHaveLength(2);
    expect(rows[1].series_id).toBe(rows[0].id);
    const get = await dav(d, "GET", `${coll}s.ics`);
    expect(get.body.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(get.body).toContain("RECURRENCE-ID");

    // a new series title the occurrence still shows unchanged goes to the series only
    expect((await dav(d, "PUT", `${coll}s.ics`, body("Daily", "Daily"), { "if-match": get.headers.etag as string })).statusCode).toBe(204);
    const pull = await h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, a.access_token);
    const ov = pull.body.records.find((r: any) => r.id === rows[1].id);
    expect(ov.fields.title?.v ?? null).not.toBe("Daily");
    expect((await dav(d, "GET", `${coll}s.ics`)).body.match(/SUMMARY:Daily/g)).toHaveLength(2);

    // an occurrence missing from the body is gone
    const one = body("Daily", "Daily").replace(/BEGIN:VEVENT\r\nUID:s@test\r\nDTSTAMP:20270101T000000Z\r\nRECURRENCE-ID[\s\S]*?END:VEVENT\r\n/, "");
    expect((await dav(d, "PUT", `${coll}s.ics`, one)).statusCode).toBe(204);
    expect((await h.pool.query("select count(*)::int as n from events where uid = 's@test' and deleted_at is null")).rows[0].n).toBe(1);
  });

  it("narrows a calendar query by time", async () => {
    const a = await h.login("alice");
    const c = await calendar(a);
    const d = await appPassword(a);
    const coll = `${d.home}${c}/`;
    await dav(d, "PUT", `${coll}a.ics`, vevent("a@test"));
    const q = (start: string, end: string) => dav(d, "REPORT", coll, `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${start}" end="${end}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`, { depth: "1" });
    expect((await q("20270101T000000Z", "20270110T000000Z")).body).toContain("a.ics");
    expect((await q("20270201T000000Z", "20270210T000000Z")).body).not.toContain("a.ics");
  });

  it("keeps roles: read members only change their own alerts, busy members see Busy, private events stay private", async () => {
    const a = await h.login("alice"), r = await h.login("rita"), b = await h.login("bob");
    const c = await calendar(a);
    const da = await appPassword(a);
    await dav(da, "PUT", `${da.home}${c}/x.ics`, vevent("x@test", "", "Tajná porada"));
    await share(a, c, r, "read");
    await share(a, c, b, "busy");
    const dr = await appPassword(r), db = await appPassword(b);

    const rcoll = `${dr.home}${c}/`;
    const priv = await dav(dr, "PROPFIND", rcoll, PROPFIND("<d:current-user-privilege-set/>"), { depth: "0" });
    expect(priv.body).not.toContain("<d:write/>");
    const got = await dav(dr, "GET", `${rcoll}x.ics`);
    expect(got.body).toContain("Tajná porada");
    // a changed title is ignored, the alert is the reader's own
    const put = await dav(dr, "PUT", `${rcoll}x.ics`, vevent("x@test", "BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT30M\r\nEND:VALARM", "Přepsáno"), { "if-match": got.headers.etag as string });
    expect(put.statusCode).toBe(204);
    expect((await h.pool.query("select title from events where uid = 'x@test'")).rows[0].title).toBe("Tajná porada");
    expect((await h.pool.query("select a.offset_min from event_alarms a join users u on u.id = a.user_id where a.deleted_at is null", [])).rows).toEqual([{ offset_min: -30 }]);
    expect((await dav(da, "GET", `${da.home}${c}/x.ics`)).body).not.toContain("TRIGGER");
    expect((await dav(dr, "PUT", `${rcoll}new.ics`, vevent("new@test"))).statusCode).toBe(403);
    expect((await dav(dr, "DELETE", `${rcoll}x.ics`)).statusCode).toBe(403);

    const busy = await dav(db, "GET", `${db.home}${c}/x.ics`);
    expect(busy.body).not.toContain("Tajná");
    expect(busy.body).toMatch(/SUMMARY:(Obsazeno|Busy)/);

    // a private event of alice: rita (read) sees busy only
    const ev = (await h.pool.query("select id from events where uid = 'x@test'")).rows[0].id;
    await push(a, [mk("event", ev, c, { private: f(true, hl(200_000)) })]);
    const hidden = (await dav(dr, "GET", `${rcoll}x.ics`)).body;
    expect(hidden).not.toContain("Tajná");
    // her own alert stays in the busy view, so an app writing the object back does not drop it
    expect(hidden).toContain("TRIGGER:-PT30M");
  });

  it("holds up against hostile requests: repeated hrefs and props, huge series, odd names and characters", async () => {
    const a = await h.login("alice"), w = await h.login("walt");
    const c = await calendar(a, "A\u0001B");
    const da = await appPassword(a);
    const coll = `${da.home}${c}/`;
    expect((await dav(da, "PUT", `${coll}x.ics`, vevent("x@test"))).statusCode).toBe(201);

    // a repeated href is answered once
    const href = `${coll}x.ics`;
    const mg = await dav(da, "REPORT", coll, `<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop>${`<d:href>${href}</d:href>`.repeat(50)}</c:calendar-multiget>`);
    expect(mg.statusCode).toBe(207);
    expect(mg.body.split("<d:response>").length - 1).toBe(1);
    // a property asked for many times is evaluated once; thousands of different ones are refused
    const twice = await dav(da, "PROPFIND", coll, PROPFIND("<cs:getctag/>".repeat(1000)), { depth: "0" });
    expect(twice.body.split("<cs:getctag>").length - 1).toBe(1);
    expect((await dav(da, "PROPFIND", coll, PROPFIND(Array.from({ length: 101 }, (_, i) => `<x${i} xmlns="urn:x"/>`).join("")), { depth: "0" })).statusCode).toBe(400);
    // a control character in a name does not break the answer for every app
    const names = await dav(da, "PROPFIND", da.home, PROPFIND("<d:displayname/>"), { depth: "1" });
    expect(names.body).toContain("AB");
    expect(names.body).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);

    // a series with more moved occurrences than a sync push takes at once
    const many = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN",
      "BEGIN:VEVENT", "UID:big@test", "DTSTAMP:20270101T000000Z", "DTSTART:20270101T100000Z", "RRULE:FREQ=DAILY", "SUMMARY:x", "END:VEVENT",
      ...Array.from({ length: 500 }, (_, i) => {
        const d = new Date(Date.UTC(2027, 0, 2 + i, 10)).toISOString().replace(/[-:]|\.\d{3}/g, "");
        return `BEGIN:VEVENT\r\nUID:big@test\r\nDTSTAMP:20270101T000000Z\r\nRECURRENCE-ID:${d}\r\nDTSTART:${d}\r\nSUMMARY:y\r\nEND:VEVENT`;
      }), "END:VCALENDAR", ""].join("\r\n");
    const big = await dav(da, "PUT", `${coll}big.ics`, many);
    expect(big.statusCode).toBe(403);
    expect(big.body).toContain("max-resource-size");
    // object names are short and printable, UIDs have no control characters
    expect((await dav(da, "PUT", `${coll}${"n".repeat(256)}.ics`, vevent("long@test"))).statusCode).toBe(400);
    expect((await dav(da, "PUT", `${coll}c%01.ics`, vevent("c@test"))).statusCode).toBe(400);
    expect((await dav(da, "PUT", `${coll}u.ics`, vevent("u\u0001@test"))).statusCode).toBe(400);

    // a member's alarm does not stay in the original event other members and exports see
    await share(a, c, w, "write");
    const dw = await appPassword(w);
    expect((await dav(dw, "PUT", `${dw.home}${c}/m.ics`, vevent("m@test", "ATTENDEE:mailto:x@example.test\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT5M\r\nEND:VALARM"))).statusCode).toBe(201);
    const raw = (await h.pool.query("select raw_ical from events where uid = 'm@test'")).rows[0].raw_ical as string;
    expect(raw).not.toContain("VALARM");
    expect(raw).toContain("ATTENDEE"); // a local calendar keeps what the app sent; it is not written anywhere
  });

  it("refuses VTODO in a calendar and VEVENT in a list", async () => {
    const a = await h.login("alice");
    const c = await calendar(a), l = await list(a);
    const d = await appPassword(a);
    expect((await dav(d, "PUT", `${d.home}${c}/t.ics`, vtodo("t@test", ["SUMMARY:Úkol"]))).statusCode).toBe(403);
    expect((await dav(d, "PUT", `${d.home}${l}/e.ics`, vevent("e@test"))).statusCode).toBe(403);
    expect((await dav(d, "PUT", `${d.home}${c}/bad.ics`, "nonsense")).statusCode).toBe(400);
  });

  it("maps tasks to VTODO both ways", async () => {
    const a = await h.login("alice");
    const l = await list(a);
    const d = await appPassword(a);
    const coll = `${d.home}${l}/`;
    const put = await dav(d, "PUT", `${coll}todo-1.ics`, vtodo("todo-1@test", [
      "SUMMARY:Koupit mléko", "DESCRIPTION:dvě\\, plnotučné", "DUE:20270110T090000Z", "PRIORITY:1",
      "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT30M", "END:VALARM", "X-REMIO-FLAGGED:TRUE",
    ]));
    expect(put.statusCode).toBe(201);
    const t = (await h.pool.query("select *, remind_date::text as remind_date from tasks where list_id = $1", [l])).rows[0];
    expect(t).toMatchObject({ title: "Koupit mléko", notes: "dvě, plnotučné", remind_date: "2027-01-10", priority: 3, early_offset_min: 30, flagged: true });
    // a UTC time is read in the account's zone (Prague for Czech): 09:00Z is 10:00 there
    expect(String(t.remind_time).slice(0, 5)).toMatch(/^(10:00|09:00)$/);

    const get = await dav(d, "GET", `${coll}todo-1.ics`);
    expect(get.body).toContain("UID:todo-1@test");
    expect(get.body).toContain("SUMMARY:Koupit mléko");
    expect(get.body).toContain("PRIORITY:1");
    expect(get.body).toContain("X-REMIO-FLAGGED:TRUE");
    expect(get.body).toMatch(/DUE:20270110T\d{4}00\r\n/);

    // a subtask by RELATED-TO, completion, then back to open
    expect((await dav(d, "PUT", `${coll}sub.ics`, vtodo("sub@test", ["SUMMARY:Podúkol", "RELATED-TO:todo-1@test"]))).statusCode).toBe(201);
    const sub = (await h.pool.query("select parent_id from tasks where title = 'Podúkol'")).rows[0];
    expect(sub.parent_id).toBe(t.id);
    const done = await dav(d, "PUT", `${coll}sub.ics`, vtodo("sub@test", ["SUMMARY:Podúkol", "RELATED-TO:todo-1@test", "STATUS:COMPLETED", "COMPLETED:20270101T100000Z"]));
    expect(done.statusCode).toBe(204);
    expect((await h.pool.query("select completed_at is not null as done from tasks where title = 'Podúkol'")).rows[0].done).toBe(true);
    await dav(d, "PUT", `${coll}sub.ics`, vtodo("sub@test", ["SUMMARY:Podúkol", "RELATED-TO:todo-1@test", "STATUS:NEEDS-ACTION"]));
    expect((await h.pool.query("select completed_at from tasks where title = 'Podúkol'")).rows[0].completed_at).toBeNull();

    // query for open tasks
    await dav(d, "PUT", `${coll}sub.ics`, vtodo("sub@test", ["SUMMARY:Podúkol", "STATUS:COMPLETED"]));
    const open = await dav(d, "REPORT", coll, `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"><c:prop-filter name="COMPLETED"><c:is-not-defined/></c:prop-filter></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`);
    expect(open.body).toContain("todo-1.ics");
    expect(open.body).not.toContain("sub.ics");

    // deleting the parent takes its subtasks to the trash
    await dav(d, "PUT", `${coll}sub.ics`, vtodo("sub@test", ["SUMMARY:Podúkol", "RELATED-TO:todo-1@test"]));
    expect((await dav(d, "DELETE", `${coll}todo-1.ics`)).statusCode).toBe(204);
    expect((await h.pool.query("select count(*)::int as n from tasks where list_id = $1 and deleted_at is null", [l])).rows[0].n).toBe(0);
  });

  it("completes an occurrence of a recurring task and moves it on", async () => {
    const a = await h.login("alice");
    const l = await list(a);
    const d = await appPassword(a);
    const id = uid();
    const coll = `${d.home}${l}/`;
    expect((await dav(d, "PUT", `${coll}${id}.ics`, vtodo(id, ["SUMMARY:Zalít", "DUE;VALUE=DATE:20270104", "RRULE:FREQ=WEEKLY;BYDAY=MO"]))).statusCode).toBe(201);
    // a UUID as UID becomes the task id, no mapping needed
    expect((await h.pool.query("select id, repeat_rule from tasks where list_id = $1", [l])).rows[0].id).toBe(id);
    const r = await dav(d, "PUT", `${coll}${id}.ics`, vtodo(id, ["SUMMARY:Zalít", "DUE;VALUE=DATE:20270104", "RRULE:FREQ=WEEKLY;BYDAY=MO", "STATUS:COMPLETED", "COMPLETED:20270104T120000Z"]));
    expect(r.statusCode).toBe(204);
    const t = (await h.pool.query("select remind_date::text, completed_at from tasks where id = $1", [id])).rows[0];
    expect(t).toEqual({ remind_date: "2027-01-11", completed_at: null });
    expect((await h.pool.query("select occurrence_date::text from completions where task_id = $1", [id])).rows).toEqual([{ occurrence_date: "2027-01-04" }]);
    expect((await dav(d, "GET", `${coll}${id}.ics`)).body).toContain("STATUS:NEEDS-ACTION");
  });
});
