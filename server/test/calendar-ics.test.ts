import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { logUrl } from "../src/app.js";
import { calCore } from "../src/lib/cal-core.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;

describe.skipIf(!url)("calendar .ics export and import (D-093, D-100)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(async () => { await h.reset(); await h.pool.query("delete from app_settings where key like 'calendar_%'"); });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session) => h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const calendar = (id: string, name = "Práce") => mk("calendar", id, id, { name: f(name, hl()), position: f("a", hl()) });
  const event = (cal: string, id: string, fields: any = {}) => mk("event", id, cal, {
    uid: f(`${id}@remio`, hl()), title: f("Porada", hl()), location: f("Karlín", hl()),
    start: f("2026-12-16T10:30:00", hl()), start_tz: f("Europe/Prague", hl()),
    end: f("2026-12-16T11:30:00", hl()), end_tz: f("Europe/Prague", hl()), ...fields,
  });
  const share = (s: Session, cal: string, userId: string, role = "read") =>
    h.call("POST", `/calendars/${cal}/members`, { user_id: userId, role }, s.access_token);
  /** GET of a feed URL through the app, as a calendar app would fetch it. */
  const fetchFeed = async (link: string, headers: Record<string, string> = {}) => {
    const r = await h.app.inject({ method: "GET", url: new URL(link).pathname, headers });
    return { status: r.statusCode, body: r.body, headers: r.headers, parsed: r.statusCode === 200 ? calCore.icsParse(r.body) : null };
  };

  it("hides link tokens from the logs", () => {
    expect(logUrl("/api/v1/ics/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ.ics?x=1")).toBe("/api/v1/ics/:token.ics");
  });

  it("serves a calendar's secret link to anyone with it, never its private events", async () => {
    await h.login("root");
    const a = await h.login("alice"), w = await h.login("wendy");
    const c = uid(), e = uid(), secret = uid();
    await push(a, [calendar(c), event(c, e, { rrule: f("FREQ=WEEKLY;COUNT=3", hl()) }), event(c, secret, { title: f("Lékař", hl()), private: f(true, hl()) })]);
    await share(a, c, await meId(w), "write");

    expect((await h.call("POST", `/calendars/${c}/ics`, {}, w.access_token)).status).toBe(403);
    expect((await h.call("GET", `/calendars/${c}/ics`, undefined, a.access_token)).body).toMatchObject({ available: true, enabled: false });
    const link = (await h.call("POST", `/calendars/${c}/ics`, { detail: "full" }, a.access_token)).body;
    expect(link.webcal_url).toMatch(/^webcal:\/\/.+\/api\/v1\/ics\/[\w-]{43}\.ics$/);
    expect((await h.call("GET", `/calendars/${c}/ics`, undefined, a.access_token)).body).toMatchObject({ enabled: true, detail: "full" });
    expect(JSON.stringify((await h.call("GET", `/calendars/${c}/ics`, undefined, a.access_token)).body)).not.toContain(link.url.split("/ics/")[1]);

    const got = await fetchFeed(link.url);
    expect(got.status).toBe(200);
    expect(got.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(got.parsed!.name).toBe("Práce");
    const byUid = Object.fromEntries(got.parsed!.events.map((x) => [x.uid, x]));
    expect(byUid[`${e}@remio`]).toMatchObject({ title: "Porada", location: "Karlín", rrule: "FREQ=WEEKLY;COUNT=3", start_tz: "Europe/Prague" });
    expect(byUid[`${secret}@remio`]).toMatchObject({ title: "Obsazeno", location: null, private: false });
    expect(got.body).not.toContain("Lékař");

    // unchanged calendar, same file: the ETag holds
    expect((await fetchFeed(link.url, { "if-none-match": got.headers.etag as string })).status).toBe(304);
    await push(a, [mk("event", e, c, { title: f("Porada týmu", hl(10)) })]);
    const after = await fetchFeed(link.url, { "if-none-match": got.headers.etag as string });
    expect(after.status).toBe(200);
    expect(after.body).toContain("Porada týmu");

    // busy only
    await h.call("PATCH", `/calendars/${c}/ics`, { detail: "busy" }, a.access_token);
    const busy = await fetchFeed(link.url);
    expect(busy.parsed!.events.map((x) => x.title)).toEqual(["Obsazeno", "Obsazeno"]);
    expect(busy.body).not.toContain("Karlín");

    // a new link replaces the old one; turning it off ends it
    const second = (await h.call("POST", `/calendars/${c}/ics`, {}, a.access_token)).body;
    expect((await fetchFeed(link.url)).status).toBe(404);
    expect((await fetchFeed(second.url)).status).toBe(200);
    expect((await h.call("GET", `/calendars/${c}/ics`, undefined, a.access_token)).body.fetched_at).not.toBeNull();
    expect((await h.call("DELETE", `/calendars/${c}/ics`, undefined, a.access_token)).status).toBe(204);
    expect((await fetchFeed(second.url)).status).toBe(404);
    expect((await fetchFeed(second.url.replace(/[\w-]{43}/, "x".repeat(43)))).status).toBe(404);
    expect((await fetchFeed(second.url.replace(/[\w-]{43}\.ics/, "short"))).status).toBe(404);
  });

  it("stops every link when the admin turns export off, and when the calendar goes to the trash", async () => {
    const root = await h.login("root");
    const a = await h.login("alice");
    const c = uid();
    await push(a, [calendar(c), event(c, uid())]);
    const link = (await h.call("POST", `/calendars/${c}/ics`, {}, a.access_token)).body;
    expect((await h.call("PATCH", "/admin/calendar", { ics_export: false }, root.access_token)).body).toMatchObject({ ics_export: false, import_max_mb: 20 });
    expect((await fetchFeed(link.url)).status).toBe(404);
    expect((await h.call("POST", "/me/ics", {}, a.access_token)).body.code).toBe("ics_export_disabled");
    expect((await h.call("GET", `/calendars/${c}/ics`, undefined, a.access_token)).body.available).toBe(false);
    expect((await h.call("PATCH", "/admin/calendar", { ics_export: true }, a.access_token)).status).toBe(403);
    await h.call("PATCH", "/admin/calendar", { ics_export: true }, root.access_token);
    expect((await fetchFeed(link.url)).status).toBe(200);
    await push(a, [mk("calendar", c, c, {}, { deleted: hl(5) })]);
    expect((await fetchFeed(link.url)).status).toBe(404);
  });

  it("gives each user one personal link with their calendars, own reminders and tasks", async () => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    const mine = uid(), hidden = uid(), theirs = uid(), own = uid(), shared = uid(), list = uid();
    await push(a, [
      calendar(mine, "Moje"), event(mine, own, { title: f("Moje soukromé", hl()), private: f(true, hl()) }),
      mk("event_alarm", uid(), mine, { event_id: f(own, hl()), offset_min: f(-30, hl()) }),
      calendar(hidden, "Skrytý"), event(hidden, uid(), { title: f("Neuvidíš", hl()) }),
      { change_id: uid(), entity: "list", id: list, list_id: list, fields: { name: f("Úkoly", hl()), position: f("a", hl()) } },
      { change_id: uid(), entity: "task", id: uid(), list_id: list, fields: { title: f("Zaplatit nájem", hl()), position: f("a", hl()), remind_date: f("2026-12-28", hl()), remind_time: f("09:00", hl()) } },
      { change_id: uid(), entity: "task", id: uid(), list_id: list, fields: { title: f("Bez data", hl()), position: f("b", hl()) } },
    ]);
    await push(b, [calendar(theirs, "Bobův"), event(theirs, shared, { title: f("Bobova porada", hl()) }), event(theirs, uid(), { title: f("Bobovo tajné", hl()), private: f(true, hl()) })]);
    await share(b, theirs, await meId(a), "read");
    // alice hides one of her calendars: it leaves the personal link too
    const member = (await pull(a)).body.records.find((r: any) => r.entity === "calendar_member" && r.calendar_id === hidden);
    await push(a, [mk("calendar_member", member.id, hidden, { hidden: f(true, hl(60_000)) })]);

    const link = (await h.call("POST", "/me/ics", { include_tasks: true }, a.access_token)).body;
    expect(link).toMatchObject({ enabled: true, include_tasks: true });
    const got = (await fetchFeed(link.url)).parsed!;
    const titles = got.events.map((x) => x.title).sort();
    expect(titles).toEqual(["Bobova porada", "Moje soukromé", "Obsazeno", "Zaplatit nájem"]);
    expect(got.events.find((x) => x.title === "Moje soukromé")!.alarms).toEqual([{ offset_min: -30 }]);
    expect(got.events.find((x) => x.title === "Zaplatit nájem")).toMatchObject({ start: "2026-12-28T09:00:00", start_tz: null });

    // bob turns alice into Busy: his events become blocks of time in her link
    await h.call("PATCH", `/calendars/${theirs}/members/${await meId(a)}`, { role: "busy" }, b.access_token);
    expect((await fetchFeed(link.url)).body).not.toContain("Bobova porada");

    // deleting the account ends the link
    expect((await h.call("DELETE", "/me", undefined, a.access_token)).status).toBe(204);
    expect((await fetchFeed(link.url)).status).toBe(404);
    expect((await h.pool.query("select count(*)::int n from ics_feeds")).rows[0].n).toBe(0);
  });

  const ICS = (title = "Porada týmu", extra = "") => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Z Outlooku",
    "BEGIN:VEVENT", "UID:series@example", "DTSTAMP:20261201T100000Z",
    "DTSTART;TZID=Europe/Prague:20260105T093000", "DTEND;TZID=Europe/Prague:20260105T100000",
    "RRULE:FREQ=WEEKLY;COUNT=10", `SUMMARY:${title}`, extra,
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT10M", "END:VALARM", "END:VEVENT",
    "BEGIN:VEVENT", "UID:series@example", "DTSTAMP:20261201T100000Z", "RECURRENCE-ID;TZID=Europe/Prague:20260112T093000",
    "DTSTART;TZID=Europe/Prague:20260113T140000", "DTEND;TZID=Europe/Prague:20260113T143000", "SUMMARY:Přesunuto", "END:VEVENT",
    "BEGIN:VEVENT", "UID:allday@example", "DTSTART;VALUE=DATE:20261224", "SUMMARY:Vánoce", "END:VEVENT",
    "BEGIN:VEVENT", "UID:broken@example", "SUMMARY:Bez začátku", "END:VEVENT",
    "END:VCALENDAR", "",
  ].filter((l) => l !== "").join("\r\n");

  it("previews and imports a file, updates by UID on the next import, and undoes an import", async () => {
    const a = await h.login("alice"), rd = await h.login("rita");
    const c = uid();
    await push(a, [calendar(c)]);
    await share(a, c, await meId(rd), "read");
    const imp = (s: Session, ics: string, preview = false) =>
      h.call("POST", `/calendars/${c}/import${preview ? "/preview" : ""}`, { ics }, s.access_token);

    const pre = (await imp(a, ICS(), true)).body;
    expect(pre.calendar.name).toBe("Z Outlooku");
    expect(pre.counts).toEqual({ new: 3, changed: 0, same: 0 });
    expect(pre.warnings.map((w: any) => w.code)).toEqual(["missing_start"]);
    expect((await h.pool.query("select count(*)::int n from events")).rows[0].n).toBe(0); // a preview writes nothing

    expect((await imp(rd, ICS())).status).toBe(403);
    const done = (await imp(a, ICS())).body;
    expect(done.counts).toEqual({ new: 3, changed: 0, same: 0 });
    const rows = (await h.pool.query("select * from events order by recurrence_id nulls first, uid")).rows;
    const master = rows.find((r: any) => r.uid === "series@example" && !r.recurrence_id);
    const override = rows.find((r: any) => r.recurrence_id);
    expect(override).toMatchObject({ series_id: master.id, recurrence_id: "2026-01-12T09:30:00", title: "Přesunuto" });
    expect(master.raw_ical).toContain("RRULE:FREQ=WEEKLY;COUNT=10");
    expect(master.end_utc.toISOString()).toBe("2026-03-09T09:00:00.000Z");
    expect((await h.pool.query("select offset_min, user_id from event_alarms")).rows).toEqual([{ offset_min: -10, user_id: await meId(a) }]);

    // the reader sees them through sync, without the original VEVENT
    const seen = (await pull(rd)).body.records.filter((r: any) => r.entity === "event");
    expect(seen).toHaveLength(3);
    expect(seen.every((r: any) => r.fields.raw_ical === undefined)).toBe(true);

    // the same file again changes nothing; a new version changes what differs
    expect((await imp(a, ICS())).body).toMatchObject({ import_id: null, counts: { new: 0, changed: 0, same: 3 } });
    const again = (await imp(a, ICS("Porada (nový čas)", "LOCATION:Zasedačka"), true)).body;
    expect(again.counts).toEqual({ new: 0, changed: 1, same: 2 });
    expect(again.items.find((i: any) => i.status === "changed").changed.sort()).toEqual(["location", "title"]);
    const v2 = (await imp(a, ICS("Porada (nový čas)", "LOCATION:Zasedačka"))).body;
    expect(v2.counts.changed).toBe(1);
    expect((await h.pool.query("select title, location from events where id = $1", [master.id])).rows[0])
      .toEqual({ title: "Porada (nový čas)", location: "Zasedačka" });

    // undo sends what the first import created to the trash
    expect((await h.call("POST", `/calendars/${c}/import/${done.import_id}/undo`, {}, a.access_token)).body).toEqual({ trashed: 3 });
    expect((await h.pool.query("select count(*)::int n from events where deleted_at is null")).rows[0].n).toBe(0);
  });

  it("refuses files over the admin limit and files that are not iCalendar", async () => {
    const root = await h.login("root");
    const c = uid();
    await push(root, [calendar(c)]);
    expect((await h.call("POST", `/calendars/${c}/import`, { ics: "hello" }, root.access_token)).body.code).toBe("invalid_ics");
    await h.call("PATCH", "/admin/calendar", { import_max_mb: 1 }, root.access_token);
    const big = ICS("x", `DESCRIPTION:${"a".repeat(1024 * 1024)}`);
    const r = await h.call("POST", `/calendars/${c}/import/preview`, { ics: big }, root.access_token);
    expect(r.status).toBe(413);
    expect((await h.call("PATCH", "/admin/calendar", { import_max_mb: 500 }, root.access_token)).status).toBe(400);
  });
});
