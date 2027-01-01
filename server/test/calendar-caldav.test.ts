import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CalDavError, normalizeDavUrl } from "../src/modules/calendar/caldav/transport.js";
import { parseXml } from "../src/modules/calendar/caldav/xml.js";
import { fakeCalDav, ORIGIN, vevent } from "./fake-caldav.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
let dav = fakeCalDav();
let tick = 0;
const hl = (dev = "aaaa", ahead = 1000) => `${Date.now() + ahead}.${String(++tick % 10000).padStart(4, "0")}.${dev}`;
const WORK = "/cal/eva/work/";

describe("CalDAV client: pieces", () => {
  it("accepts only public https addresses", () => {
    expect(normalizeDavUrl("dav.example.com")).toBe("https://dav.example.com/");
    for (const bad of ["http://dav.example.com", "https://user:pw@dav.example.com", "https://127.0.0.1/", "https://10.0.0.1/dav", "ftp://x"]) {
      expect(() => normalizeDavUrl(bad), bad).toThrow(CalDavError);
    }
  });
  it("reads namespaced XML and refuses a DOCTYPE", () => {
    const d = parseXml(`<?xml version="1.0"?><x:a xmlns:x="DAV:"><x:b n="1">t &amp; <![CDATA[<raw>]]></x:b></x:a>`);
    const b = d.children[0]!.children[0]!;
    expect(b.name).toBe("{DAV:}b");
    expect(b.attrs.n).toBe("1");
    expect(b.text).toBe("t & <raw>");
    expect(() => parseXml(`<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>`)).toThrow();
  });
  it("parses hostile XML in linear time and keeps to its limits", () => {
    const t = Date.now();
    expect(() => parseXml(`<a ${"b".repeat(2_000_000)}>`)).toThrow(); // no "=": once quadratic
    const decls = Array.from({ length: 60 }, (_, i) => `xmlns:p${i}="x"`).join(" ");
    expect(parseXml(`<r ${decls}>${"<a/>".repeat(200_000)}</r>`).children[0]!.children).toHaveLength(200_000);
    expect(Date.now() - t).toBeLessThan(3000);
    expect(() => parseXml(`<r ${Array.from({ length: 65 }, (_, i) => `a${i}="1"`).join(" ")}/>`)).toThrow(/attributes/);
    expect(() => parseXml(`<r>${"<a/>".repeat(500_001)}</r>`)).toThrow(/elements/);
    // a child keeps the parent's namespaces and can override one
    const d = parseXml(`<d:a xmlns:d="DAV:"><d:b/><d:c xmlns:d="X"/><e xmlns="Y"/></d:a>`).children[0]!;
    expect(d.children.map((c) => c.name)).toEqual(["{DAV:}b", "{X}c", "{Y}e"]);
  });
});

describe.skipIf(!url)("CalDAV client (D-093)", () => {
  beforeAll(async () => { h = await setup({ davTransport: (r) => dav.transport(r) }); });
  beforeEach(async () => {
    await h.reset();
    dav = fakeCalDav();
    dav.addCalendar(WORK, { name: "Práce", color: "#3366ccff" });
    dav.addCalendar("/cal/eva/todo/", { name: "Úkoly", comps: ["VTODO"] });
  });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session) => h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, s.access_token);
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) => ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const status = (r: any) => r.body.results.map((x: any) => (x.status === "rejected" ? x.error.code : x.status));
  const sync = async (calendarId: string) => {
    // the job's path, with the app's own key: via the "sync now" endpoint, which a fresh calendar allows
    await h.pool.query("update calendars set synced_at = now() - interval '2 minutes' where id = $1", [calendarId]);
    return h.call("POST", `/calendars/${calendarId}/caldav/sync`, undefined, owner.access_token);
  };
  let owner: Session;
  const events = async (s: Session, cal: string) =>
    ((await pull(s)).body.records as any[]).filter((r) => r.entity === "event" && r.calendar_id === cal && !r.deleted);

  async function connected() {
    owner = await h.login("root");
    const acc = await h.call("POST", "/calendars/caldav/accounts", { url: ORIGIN, username: "eva", password: "app-password" }, owner.access_token);
    expect(acc.status).toBe(201);
    const c = await h.call("POST", `/calendars/caldav/accounts/${acc.body.id}/calendars`, { url: `${ORIGIN}${WORK}` }, owner.access_token);
    expect(c.status).toBe(201);
    expect(c.body.error).toBeNull();
    return { account: acc.body, cal: c.body.calendar_id as string };
  }

  it("signs in, lists the calendars with events and keeps the password to itself", async () => {
    owner = await h.login("root");
    const bad = await h.call("POST", "/calendars/caldav/accounts", { url: ORIGIN, username: "eva", password: "wrong" }, owner.access_token);
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe("caldav_auth");
    expect((await h.call("POST", "/calendars/caldav/accounts", { url: "http://dav.example.com", username: "eva", password: "x" }, owner.access_token)).body.code).toBe("caldav_invalid_url");

    const r = await h.call("POST", "/calendars/caldav/accounts", { url: ORIGIN, username: "eva", password: "app-password" }, owner.access_token);
    expect(r.status).toBe(201);
    expect(r.body.remote).toEqual([{ url: `${ORIGIN}${WORK}`, name: "Práce", color: "#3366cc", read_only: false, connected: false }]);
    expect(JSON.stringify(r.body)).not.toContain("app-password");
    const list = await h.call("GET", "/calendars/caldav/accounts", undefined, owner.access_token);
    expect(list.body[0].username).toBe("eva");
    expect(JSON.stringify(list.body)).not.toContain("app-password");
    const stored = (await h.pool.query("select cred_enc from caldav_accounts")).rows[0].cred_enc;
    expect(stored).not.toContain("app-password");
    expect((await h.call("POST", "/calendars/caldav/accounts", { url: ORIGIN, username: "eva", password: "app-password" }, owner.access_token)).body.code).toBe("caldav_exists");
    // only a calendar the server lists can be connected
    expect((await h.call("POST", `/calendars/caldav/accounts/${r.body.id}/calendars`, { url: "https://evil.example.org/cal/" }, owner.access_token)).status).toBe(404);
  });

  it("brings the server's events in, with their series and overrides", async () => {
    dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada", extra: ["RRULE:FREQ=WEEKLY"], overrides: [
      "BEGIN:VEVENT", "UID:a@x", "RECURRENCE-ID;TZID=Europe/Prague:20270112T100000", "DTSTART;TZID=Europe/Prague:20270112T120000",
      "DTEND;TZID=Europe/Prague:20270112T130000", "SUMMARY:Porada později", "END:VEVENT"] }));
    dav.put(WORK, "b.ics", vevent("b@x", { title: "Oběd" }));
    const { cal } = await connected();
    const got = await events(owner, cal);
    expect(got.map((e) => e.fields.title.v).sort()).toEqual(["Oběd", "Porada", "Porada později"]);
    const calRec = ((await pull(owner)).body.records as any[]).find((r) => r.id === cal);
    expect(calRec.fields.kind.v).toBe("caldav");
    expect(calRec.fields.synced_at.v).toBeTruthy();
  });

  it("takes changes, new and removed events from the server", async () => {
    dav.put(WORK, "a.ics", vevent("a@x"));
    dav.put(WORK, "b.ics", vevent("b@x", { title: "Oběd" }));
    const { cal } = await connected();
    dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada (přesunuto)", start: "20270105T140000", end: "20270105T150000" }));
    dav.remove(WORK, "b.ics");
    dav.put(WORK, "c.ics", vevent("c@x", { title: "Nová" }));
    expect((await sync(cal)).status).toBe(200);
    const got = await events(owner, cal);
    expect(got.map((e) => e.fields.title.v).sort()).toEqual(["Nová", "Porada (přesunuto)"]);
    expect(got.find((e) => e.fields.title.v === "Nová")).toBeDefined();
    // nothing was written out: nothing changed here
    expect(dav.log.filter((l) => l.method === "PUT" || l.method === "DELETE")).toEqual([]);
  });

  it("takes a change from the server whose LAST-MODIFIED did not move, when nothing changed here", async () => {
    const modified = "20260101T000000Z";
    dav.put(WORK, "a.ics", vevent("a@x", { modified }));
    const { cal } = await connected();
    dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada týmu", modified }));
    await sync(cal);
    expect((await events(owner, cal))[0].fields.title.v).toBe("Porada týmu");
    expect(dav.get(WORK, "a.ics")!.data).toContain("SUMMARY:Porada týmu");
    expect(dav.log.filter((l) => l.method === "PUT")).toEqual([]);
  });

  it("writes a change made here back with If-Match, keeping what remio does not model", async () => {
    dav.put(WORK, "a.ics", vevent("a@x", { extra: ["ORGANIZER;CN=Eva:mailto:eva@example.org", "ATTENDEE;PARTSTAT=ACCEPTED:mailto:jan@example.org", "X-CUSTOM:42"] }));
    const { cal } = await connected();
    const [e] = await events(owner, cal);
    const etag = dav.get(WORK, "a.ics")!.etag;
    expect(status(await push(owner, [mk("event", e.id, cal, { title: f("Porada s Janem", hl()) })]))).toEqual(["applied"]);
    const st = await h.call("GET", `/calendars/${cal}/caldav`, undefined, owner.access_token);
    expect(st.body.pending).toBe(1);
    await sync(cal);
    const put = dav.log.find((l) => l.method === "PUT")!;
    expect(put.headers["if-match"]).toBe(etag);
    const data = dav.get(WORK, "a.ics")!.data;
    expect(data).toContain("SUMMARY:Porada s Janem");
    for (const kept of ["ORGANIZER;CN=Eva:mailto:eva@example.org", "ATTENDEE;PARTSTAT=ACCEPTED:mailto:jan@example.org", "X-CUSTOM:42"]) expect(data).toContain(kept);
    expect(data).not.toContain("METHOD:");
    expect((await h.call("GET", `/calendars/${cal}/caldav`, undefined, owner.access_token)).body.pending).toBe(0);
    // the next round finds nothing to do on either side
    dav.log.length = 0;
    await sync(cal);
    expect(dav.log.filter((l) => l.method === "PUT")).toEqual([]);
    expect((await events(owner, cal))[0].fields.title.v).toBe("Porada s Janem");
  });

  it("creates new events with If-None-Match and deletes removed ones", async () => {
    dav.put(WORK, "a.ics", vevent("a@x"));
    const { cal } = await connected();
    const [a] = await events(owner, cal);
    const n = uid();
    expect(status(await push(owner, [
      mk("event", n, cal, { uid: f(`${n}@remio`, hl()), title: f("Z remia", hl()), start: f("2027-01-06T09:00:00", hl()), start_tz: f("Europe/Prague", hl()),
        end: f("2027-01-06T10:00:00", hl()), end_tz: f("Europe/Prague", hl()) }),
      mk("event", a.id, cal, {}, { deleted: hl() }),
    ]))).toEqual(["applied", "applied"]);
    await sync(cal);
    const put = dav.log.find((l) => l.method === "PUT")!;
    expect(put.headers["if-none-match"]).toBe("*");
    expect(put.body).toContain(`UID:${n}@remio`);
    expect(dav.log.find((l) => l.method === "DELETE")?.path).toBe(`${WORK}a.ics`);
    expect([...dav.cals.get(WORK)!.objects.keys()]).toHaveLength(1);
  });

  it("merges field by field: different fields both stay, the same field goes to the newer change", async () => {
    dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada" }));
    const { cal } = await connected();
    const [e] = await events(owner, cal);
    // here: the place; there (earlier): the title and, later than here, the time
    expect(status(await push(owner, [mk("event", e.id, cal, { location: f("Zasedačka", hl("aaaa", 0)), notes: f("agenda", hl("aaaa", 0)) })]))).toEqual(["applied"]);
    await new Promise((r) => setTimeout(r, 5));
    const future = new Date(Date.now() + 3_600_000).toISOString().replace(/[-:]|\.\d{3}/g, "");
    dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada týmu", modified: future, extra: ["DESCRIPTION:jiná agenda"] }));
    await sync(cal);
    const [m] = await events(owner, cal);
    expect(m.fields.title.v).toBe("Porada týmu");
    expect(m.fields.location.v).toBe("Zasedačka");
    // LAST-MODIFIED in the future counts as the time of the download, which is newer than the edit here
    expect(m.fields.notes.v).toBe("jiná agenda");
    const data = dav.get(WORK, "a.ics")!.data;
    expect(data).toContain("LOCATION:Zasedačka");
    expect(data).toContain("SUMMARY:Porada týmu");

    // an older change outside loses against a newer one here
    expect(status(await push(owner, [mk("event", e.id, cal, { title: f("Porada (remio)", hl("aaaa", 2000)) })]))).toEqual(["applied"]);
    dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada (venku)", modified: "20260101T000000Z", extra: ["LOCATION:Zasedačka", "DESCRIPTION:jiná agenda"] }));
    await sync(cal);
    expect((await events(owner, cal))[0].fields.title.v).toBe("Porada (remio)");
    expect(dav.get(WORK, "a.ics")!.data).toContain("SUMMARY:Porada (remio)");
  });

  it("merges again when the server changed the event during the write (412)", async () => {
    dav.put(WORK, "a.ics", vevent("a@x"));
    const { cal } = await connected();
    const [e] = await events(owner, cal);
    await push(owner, [mk("event", e.id, cal, { location: f("Zasedačka", hl()) })]);
    let once = true;
    dav.onBeforePut(() => {
      if (!once) return;
      once = false;
      // LAST-MODIFIED ahead of the clock: it counts as the time of the download
      dav.put(WORK, "a.ics", vevent("a@x", { title: "Porada venku", modified: new Date(Date.now() + 3_600_000).toISOString().replace(/[-:]|\.\d{3}/g, "") }));
    });
    // the server changes the event between the look at its tag and the write: the write meets the change
    await sync(cal);
    const data = dav.get(WORK, "a.ics")!.data;
    expect(data).toContain("LOCATION:Zasedačka");
    expect(data).toContain("SUMMARY:Porada venku");
    expect(dav.log.filter((l) => l.method === "PUT")).toHaveLength(2);
  });

  it("shows a refused password on the calendar and recovers with a new one", async () => {
    dav.put(WORK, "a.ics", vevent("a@x"));
    const { account, cal } = await connected();
    dav.state.password = "rotated";
    const r = await sync(cal);
    expect(r.body.error).toBe("auth");
    const accs = await h.call("GET", "/calendars/caldav/accounts", undefined, owner.access_token);
    expect(accs.body[0].error).toBe("auth");
    expect((await h.call("PATCH", `/calendars/caldav/accounts/${account.id}`, { password: "wrong" }, owner.access_token)).status).toBe(401);
    expect((await h.call("PATCH", `/calendars/caldav/accounts/${account.id}`, { password: "rotated" }, owner.access_token)).status).toBe(200);
    expect((await sync(cal)).body.error).toBeNull();
  });

  it("lets writers edit, keeps invitations out, and leaves other users' accounts alone", async () => {
    dav.put(WORK, "a.ics", vevent("a@x"));
    const { account, cal } = await connected();
    const x = await h.login("xena");
    expect((await h.call("GET", "/calendars/caldav/accounts", undefined, x.access_token)).body).toEqual([]);
    expect((await h.call("DELETE", `/calendars/caldav/accounts/${account.id}`, undefined, x.access_token)).status).toBe(404);
    expect((await h.call("GET", `/calendars/${cal}/caldav`, undefined, x.access_token)).status).toBe(404);
    const [e] = await events(owner, cal);
    const xid = (await h.call("GET", "/me", undefined, x.access_token)).body.id;
    expect(status(await push(owner, [mk("event_attendee", uid(), cal, { event_id: f(e.id, hl()), user_id: f(xid, hl()) })]))).toEqual(["read_only_calendar"]);
  });

  it("disconnecting the account sends its calendars to the trash and forgets the password", async () => {
    dav.put(WORK, "a.ics", vevent("a@x"));
    const { account, cal } = await connected();
    expect((await h.call("DELETE", `/calendars/caldav/accounts/${account.id}`, undefined, owner.access_token)).status).toBe(204);
    expect((await h.pool.query("select deleted_at from calendars where id = $1", [cal])).rows[0].deleted_at).not.toBeNull();
    for (const t of ["caldav_accounts", "caldav_collections", "caldav_objects"]) {
      expect((await h.pool.query(`select count(*)::int as n from ${t}`)).rows[0].n, t).toBe(0);
    }
    // nothing was deleted on the server
    expect(dav.get(WORK, "a.ics")).toBeDefined();
  });

  it("deleting the user account removes the connection with its password", async () => {
    await h.login("admin");
    dav.put(WORK, "a.ics", vevent("a@x"));
    const { cal } = await connected();
    expect((await h.call("DELETE", "/me", undefined, owner.access_token)).status).toBe(204);
    expect((await h.pool.query("select count(*)::int as n from caldav_accounts")).rows[0].n).toBe(0);
    expect((await h.pool.query("select count(*)::int as n from calendars where id = $1", [cal])).rows[0].n).toBe(0);
  });

});
