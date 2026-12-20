import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;

/** A private event stays private in its overrides, links, search and import (D-091, D-101). */
describe.skipIf(!url)("private events and their series", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0) => h.call("GET", `/sync/pull?cursor=${cursor}&modules=tasks,calendar,links`, undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const share = async (s: Session, cal: string, who: Session, role: string) =>
    h.call("POST", `/calendars/${cal}/members`, { user_id: await meId(who), role }, s.access_token);
  const status = (r: any) => r.body.results.map((x: any) => (x.status === "rejected" ? x.error.code : x.status));

  /** Alice's calendar with her private daily series and one moved occurrence that has only the fields it changed. */
  async function privateSeries() {
    const a = await h.login("alice"), rd = await h.login("rita"), b = await h.login("bob");
    const c = uid(), m = uid(), ov = uid();
    const ev = (id: string, fields: any, o = 0, dev = "aaaa") => mk("event", id, c, {
      uid: f(`${m}@remio`, hl(o, dev)), start: f("2026-12-16T10:30:00", hl(o, dev)), start_tz: f("Europe/Prague", hl(o, dev)),
      end: f("2026-12-16T11:30:00", hl(o, dev)), end_tz: f("Europe/Prague", hl(o, dev)), ...fields,
    });
    expect(status(await push(a, [
      mk("calendar", c, c, { name: f("Alice", hl()), position: f("a", hl()) }),
      ev(m, { title: f("Lékař", hl()), private: f(true, hl()), rrule: f("FREQ=DAILY", hl()) }),
      ev(ov, { series_id: f(m, hl()), recurrence_id: f("2026-12-17T10:30:00", hl()),
        start: f("2026-12-17T10:30:00", hl()), end: f("2026-12-17T11:30:00", hl()),
        title: f("Onkologie", hl()), notes: f("výsledky biopsie", hl()) }),
    ]))).toEqual(["applied", "applied", "applied"]);
    await share(a, c, rd, "read");
    await share(a, c, b, "write");
    return { a, rd, b, c, m, ov, ev };
  }

  it("sends an override of a private series to others as busy only, and search does not find it", async () => {
    const { a, rd, ov } = await privateSeries();
    const got = (await pull(rd)).body.records.find((r: any) => r.id === ov);
    expect(got.busy).toBe(true);
    expect(got.fields.title).toBeUndefined();
    expect(got.fields.notes).toBeUndefined();
    for (const q of ["onkologie", "lékař"]) {
      const s = await h.call("GET", `/search?q=${encodeURIComponent(q)}&modules=calendar`, undefined, rd.access_token);
      expect(s.status).toBe(200);
      expect(s.body.events ?? []).toEqual([]);
    }
    // the owner still finds her own
    const own = await h.call("GET", "/search?q=onkologie&modules=calendar", undefined, a.access_token);
    expect(own.body.events.map((e: any) => e.id)).toEqual([ov]);
  });

  it("does not let a write member change, delete or add occurrences of someone else's private series", async () => {
    const { b, c, m, ov, ev } = await privateSeries();
    expect(status(await push(b, [mk("event", ov, c, { title: f("od Boba", hl(10, "bbbb")) })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [mk("event", ov, c, {}, { deleted: hl(11, "bbbb") })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [mk("event", m, c, { title: f("od Boba", hl(12, "bbbb")) })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [ev(uid(), { series_id: f(m, hl(13, "bbbb")), recurrence_id: f("2026-12-18T10:30:00", hl(13, "bbbb")),
      start: f("2026-12-18T10:30:00", hl(13, "bbbb")), end: f("2026-12-18T11:30:00", hl(13, "bbbb")),
      status: f("cancelled", hl(13, "bbbb")) }, 13, "bbbb")]))).toEqual(["forbidden"]);
    const row = (await h.pool.query("select title, deleted_at from events where id = $1", [ov])).rows[0];
    expect(row).toEqual({ title: "Onkologie", deleted_at: null });
  });

  it("re-sends the overrides when the series stops or starts being private", async () => {
    const { a, rd, c, m, ov } = await privateSeries();
    const first = (await pull(rd)).body;
    expect(status(await push(a, [mk("event", m, c, { private: f(false, hl(20)) })]))).toEqual(["applied"]);
    const second = (await pull(rd, first.next_cursor)).body;
    const got = second.records.find((r: any) => r.id === ov);
    expect(got.busy ?? false).toBe(false);
    expect(got.fields.title.v).toBe("Onkologie");
    expect(status(await push(a, [mk("event", m, c, { private: f(true, hl(30)) })]))).toEqual(["applied"]);
    const third = (await pull(rd, second.next_cursor)).body;
    expect(third.records.find((r: any) => r.id === ov)).toEqual(expect.objectContaining({ busy: true }));
  });

  it("lets only the creator or the owner decide whether an event is private", async () => {
    const a = await h.login("alice"), b = await h.login("bob"), w = await h.login("wendy");
    const c = uid(), e = uid(), mine = uid();
    const ev = (id: string, who: string, o: number) => mk("event", id, c, {
      uid: f(`${id}@remio`, hl(o, who)), title: f("Porada", hl(o, who)), start: f("2027-01-05T10:00:00", hl(o, who)),
      start_tz: f("Europe/Prague", hl(o, who)), end: f("2027-01-05T11:00:00", hl(o, who)), end_tz: f("Europe/Prague", hl(o, who)),
    });
    await push(a, [mk("calendar", c, c, { name: f("Tým", hl()), position: f("a", hl()) }), ev(e, "aaaa", 0)]);
    await share(a, c, b, "write");
    await share(a, c, w, "write");
    // bob may edit alice's event, but not hide it from everyone else
    expect(status(await push(b, [mk("event", e, c, { title: f("Porada týmu", hl(10, "bbbb")) })]))).toEqual(["applied"]);
    expect(status(await push(b, [mk("event", e, c, { private: f(true, hl(11, "bbbb")) })]))).toEqual(["forbidden"]);
    // his own new event he makes private, and wendy cannot undo that
    expect(status(await push(b, [{ ...ev(mine, "bbbb", 12), fields: { ...ev(mine, "bbbb", 12).fields, private: f(true, hl(12, "bbbb")) } }]))).toEqual(["applied"]);
    expect(status(await push(w, [mk("event", mine, c, { private: f(false, hl(13, "wwww")) })]))).toEqual(["forbidden"]);
    // the owner of the calendar may
    expect(status(await push(a, [mk("event", mine, c, { private: f(false, hl(14)) })]))).toEqual(["applied"]);
  });

  it("does not let a write member see or change someone else's private events through import", async () => {
    const { a, b, c, m, ov } = await privateSeries();
    const single = uid();
    await push(a, [mk("event", single, c, {
      uid: f("secret@example.com", hl()), title: f("Pohovor", hl()), private: f(true, hl()),
      start: f("2027-01-05T10:00:00", hl()), start_tz: f("Europe/Prague", hl()), end: f("2027-01-05T11:00:00", hl()), end_tz: f("Europe/Prague", hl()),
    })]);
    const ics = (title: string) => [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN",
      "BEGIN:VEVENT", "UID:secret@example.com", "DTSTART;TZID=Europe/Prague:20270105T100000", "DTEND;TZID=Europe/Prague:20270105T110000", `SUMMARY:${title}`, "END:VEVENT",
      "BEGIN:VEVENT", `UID:${m}@remio`, "RECURRENCE-ID;TZID=Europe/Prague:20261217T103000", "DTSTART;TZID=Europe/Prague:20261217T120000",
      "DTEND;TZID=Europe/Prague:20261217T130000", `SUMMARY:${title}`, "END:VEVENT",
      "BEGIN:VEVENT", `UID:${m}@remio`, "RECURRENCE-ID;TZID=Europe/Prague:20261219T103000", "DTSTART;TZID=Europe/Prague:20261219T120000",
      "DTEND;TZID=Europe/Prague:20261219T130000", `SUMMARY:${title}`, "END:VEVENT",
      "END:VCALENDAR", "",
    ].join("\r\n");

    // the preview cannot be used to guess the content: a right and a wrong title look the same
    const right = await h.call("POST", `/calendars/${c}/import/preview`, { ics: ics("Pohovor") }, b.access_token);
    const wrong = await h.call("POST", `/calendars/${c}/import/preview`, { ics: ics("Něco jiného") }, b.access_token);
    expect(right.status).toBe(200);
    const strip = (body: any) => JSON.stringify(body, (k, v) => (k === "title" || k === "summary" ? undefined : v));
    expect(strip(right.body)).toBe(strip(wrong.body));
    expect(right.body.warnings.filter((w: any) => w.code === "protected")).toHaveLength(3);

    const done = await h.call("POST", `/calendars/${c}/import`, { ics: ics("Přepsáno") }, b.access_token);
    expect(done.status).toBe(200);
    const rows = (await h.pool.query("select id, title, private from events where calendar_id = $1 and deleted_at is null order by id", [c])).rows;
    expect(rows.find((r: any) => r.id === single)).toEqual({ id: single, title: "Pohovor", private: true });
    expect(rows.find((r: any) => r.id === ov)).toEqual({ id: ov, title: "Onkologie", private: false });
    expect(rows).toHaveLength(3); // no new occurrence of the private series either

    // the owner of the calendar imports over it as before
    const own = await h.call("POST", `/calendars/${c}/import`, { ics: ics("Přepsáno") }, a.access_token);
    expect(own.status).toBe(200);
    const after = (await h.pool.query("select title from events where id = $1", [single])).rows[0];
    expect(after.title).toBe("Přepsáno");
  });

  it("checks the calendar role before reading the file, and undo only removes the importer's events", async () => {
    const a = await h.login("alice"), b = await h.login("bob"), x = await h.login("xena");
    const c = uid();
    await push(a, [mk("calendar", c, c, { name: f("Tým", hl()), position: f("a", hl()) })]);
    await share(a, c, b, "write");
    // not a member: refused before the (here invalid) file is read
    const r = await h.call("POST", `/calendars/${c}/import`, { ics: "not a calendar" }, x.access_token);
    expect(r.status).toBe(404);
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN",
      "BEGIN:VEVENT", "UID:one@example.com", "DTSTART:20270105T100000Z", "DTEND:20270105T110000Z", "SUMMARY:Jedna", "END:VEVENT",
      "END:VCALENDAR", ""].join("\r\n");
    const imp = await h.call("POST", `/calendars/${c}/import`, { ics }, b.access_token);
    expect(imp.status).toBe(200);
    const importId = imp.body.import_id;
    // alice cannot undo bob's import into nothing; bob can
    const undoA = await h.call("POST", `/calendars/${c}/import/${importId}/undo`, undefined, a.access_token);
    expect(undoA.body.trashed).toBe(0);
    const undoB = await h.call("POST", `/calendars/${c}/import/${importId}/undo`, undefined, b.access_token);
    expect(undoB.body.trashed).toBe(1);
  });
});
