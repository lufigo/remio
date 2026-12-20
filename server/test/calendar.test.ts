import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runCleanup } from "../src/jobs/cleanup.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;

describe.skipIf(!url)("calendar sync (D-089 to D-101)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0, modules = "tasks,calendar") =>
    h.call("GET", `/sync/pull?cursor=${cursor}${modules ? `&modules=${modules}` : ""}`, undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const calendar = (id: string, name = "Práce") => mk("calendar", id, id, { name: f(name, hl()), position: f("a", hl()) });
  const event = (cal: string, id: string, fields: any = {}) => mk("event", id, cal, {
    uid: f(`${id}@remio`, hl()), title: f("Porada", hl()),
    start: f("2026-12-16T10:30:00", hl()), start_tz: f("Europe/Prague", hl()),
    end: f("2026-12-16T11:30:00", hl()), end_tz: f("Europe/Prague", hl()), ...fields,
  });
  const share = (s: Session, cal: string, userId: string, role = "read") =>
    h.call("POST", `/calendars/${cal}/members`, { user_id: userId, role }, s.access_token);
  const status = (r: any) => r.body.results.map((x: any) => x.status === "rejected" ? x.error.code : x.status);
  const row = async (id: string) => (await h.pool.query("select * from events where id = $1", [id])).rows[0];

  it("gives every account one Personal calendar on its first calendar pull, never again", async () => {
    const a = await h.login("alice");
    const first = (await pull(a)).body;
    const cals = first.records.filter((r: any) => r.entity === "calendar");
    expect(cals.map((c: any) => c.fields.name.v)).toEqual(["Osobní"]);
    expect(first.records.find((r: any) => r.entity === "calendar_member").fields.role.v).toBe("owner");
    expect(first.calendar_removed).toEqual([]);
    await pull(a);
    expect((await h.pool.query("select count(*)::int n from calendars")).rows[0].n).toBe(1);
    // deleted by its owner: it does not come back
    await push(a, [mk("calendar", cals[0].id, cals[0].id, {}, { deleted: hl(5) })]);
    await pull(a);
    expect((await h.pool.query("select count(*)::int n from calendars where deleted_at is null")).rows[0].n).toBe(0);
  });

  it("keeps calendar entities away from clients that do not ask for them", async () => {
    const a = await h.login("alice");
    const c = uid();
    await push(a, [calendar(c), event(c, uid())]);
    const old = (await pull(a, 0, "")).body;
    expect(old.records.filter((r: any) => r.entity.startsWith("calendar") || r.entity === "event")).toEqual([]);
    expect(old.calendar_removed).toBeUndefined();
    expect((await h.call("GET", "/sync/pull?cursor=0&modules=tasks,mail", undefined, a.access_token)).status).toBe(400);
    const both = (await pull(a)).body;
    const ev = both.records.find((r: any) => r.entity === "event");
    expect(ev.calendar_id).toBe(c);
    expect(ev.list_id).toBeUndefined();
  });

  it("stores the UTC range of a series from cal-core and rejects bad times", async () => {
    const a = await h.login("alice");
    const c = uid(), e = uid(), weekly = uid(), allDay = uid();
    const r = await push(a, [
      calendar(c), event(c, e),
      event(c, weekly, { rrule: f("FREQ=WEEKLY;COUNT=3", hl()) }),
      event(c, allDay, { start: f("2026-12-24", hl()), start_tz: f(null, hl()), end: f("2026-12-27", hl()), end_tz: f(null, hl()) }),
    ]);
    expect(status(r)).toEqual(["applied", "applied", "applied", "applied"]);
    expect((await row(e)).start_utc.toISOString()).toBe("2026-12-16T09:30:00.000Z");
    expect((await row(e)).end_utc.toISOString()).toBe("2026-12-16T10:30:00.000Z");
    expect((await row(weekly)).end_utc.toISOString()).toBe("2026-12-30T10:30:00.000Z");
    expect((await row(allDay)).start_utc.toISOString()).toBe("2026-12-23T10:00:00.000Z"); // ±14 h for dates

    // the end moves the range; an endless rule clears the end
    await push(a, [mk("event", weekly, c, { rrule: f("FREQ=WEEKLY", hl(10)) })]);
    expect((await row(weekly)).end_utc).toBeNull();

    const bad = await push(a, [
      event(c, uid(), { rrule: f("FREQ=MINUTELY", hl()) }),
      event(c, uid(), { start_tz: f("Mars/Olympus", hl()) }),
      event(c, uid(), { end: f("2026-12-16T09:00:00", hl()) }),
      mk("event", e, c, { start: f("2026-12-16T12:00:00", hl(20)) }), // would end before it starts
    ]);
    expect(status(bad)).toEqual(["validation", "validation", "validation", "validation"]);
  });

  it("checks overrides against their master", async () => {
    const a = await h.login("alice");
    const c = uid(), m = uid(), other = uid();
    await push(a, [calendar(c), event(c, m, { rrule: f("FREQ=WEEKLY", hl()) }), event(c, other)]);
    const ov = (id: string, fields: any) => event(c, id, { uid: f(`${m}@remio`, hl()), ...fields });
    const r = await push(a, [
      ov(uid(), { series_id: f(m, hl()), recurrence_id: f("2026-12-23T10:30:00", hl()), start: f("2026-12-24T14:00:00", hl()), end: f("2026-12-24T15:00:00", hl()) }),
      ov(uid(), { series_id: f(m, hl()) }), // no recurrence id
      event(c, uid(), { series_id: f(m, hl()), recurrence_id: f("2026-12-30T10:30:00", hl()) }), // different uid
      ov(uid(), { series_id: f(uid(), hl()), recurrence_id: f("2026-12-30T10:30:00", hl()) }), // unknown master
      ov(uid(), { series_id: f(m, hl()), recurrence_id: f("2026-12-23T10:30:00", hl()) }), // same occurrence twice
    ]);
    expect(status(r)).toEqual(["applied", "validation", "validation", "validation", "conflict"]);
    void other;
  });

  it("enforces roles: owner and write edit events, read and busy do not, only the owner edits the calendar", async () => {
    const a = await h.login("alice"), w = await h.login("wendy"), rd = await h.login("rita"), b = await h.login("bob");
    const c = uid(), e = uid();
    await push(a, [calendar(c), event(c, e)]);
    await share(a, c, await meId(w), "write");
    await share(a, c, await meId(rd), "read");
    await share(a, c, await meId(b), "busy");

    expect(status(await push(w, [mk("event", e, c, { title: f("by wendy", hl(10, "wwww")) }), event(c, uid())]))).toEqual(["applied", "applied"]);
    expect(status(await push(rd, [mk("event", e, c, { title: f("by rita", hl(20, "rrrr")) }), event(c, uid())]))).toEqual(["forbidden", "forbidden"]);
    expect(status(await push(b, [mk("event", e, c, { title: f("by bob", hl(30, "bbbb")) })]))).toEqual(["forbidden"]);
    expect(status(await push(w, [mk("calendar", c, c, { name: f("Mine", hl(40, "wwww")) })]))).toEqual(["forbidden"]);
    expect(status(await push(w, [mk("calendar", c, c, {}, { deleted: hl(40, "wwww") })]))).toEqual(["forbidden"]);
    expect(status(await push(a, [mk("calendar", c, c, { name: f("Tým", hl(50)) })]))).toEqual(["applied"]);
    // nobody outside the calendar
    const x = await h.login("xena");
    expect(status(await push(x, [mk("event", e, c, { title: f("x", hl(60, "xxxx")) }), event(c, uid())]))).toEqual(["forbidden", "forbidden"]);
  });

  it("sends busy members and others' private events only the time, without the original VEVENT", async () => {
    const a = await h.login("alice"), rd = await h.login("rita"), b = await h.login("bob");
    const c = uid(), plain = uid(), secret = uid();
    await push(a, [
      calendar(c),
      event(c, plain, { location: f("Karlín", hl()), raw_ical: f("BEGIN:VEVENT\r\nX-SECRET:1\r\nEND:VEVENT", hl()) }),
      event(c, secret, { title: f("Lékař", hl()), private: f(true, hl()) }),
    ]);
    await share(a, c, await meId(rd), "read");
    await share(a, c, await meId(b), "busy");
    const events = async (s: Session) => Object.fromEntries((await pull(s)).body.records
      .filter((r: any) => r.entity === "event").map((r: any) => [r.id, r]));

    const owner = await events(a);
    expect(owner[plain].fields.location.v).toBe("Karlín");
    expect(owner[plain].fields.raw_ical).toBeUndefined(); // never to devices, not even the owner's
    expect(owner[secret].fields.title.v).toBe("Lékař");
    expect(owner[secret].busy).toBeUndefined();

    const reader = await events(rd);
    expect(reader[plain].fields.title.v).toBe("Porada");
    expect(reader[secret].busy).toBe(true);
    expect(reader[secret].fields.title).toBeUndefined();
    expect(reader[secret].fields.start.v).toBe("2026-12-16T10:30:00");

    const busy = await events(b);
    expect(busy[plain].busy).toBe(true);
    expect(Object.keys(busy[plain].fields).sort()).toEqual(["end", "end_tz", "start", "start_tz", "uid"]);

    // a role change re-sends the calendar in the new projection
    const cursor = (await pull(b)).body.next_cursor;
    expect((await h.call("PATCH", `/calendars/${c}/members/${await meId(b)}`, { role: "read" }, a.access_token)).status).toBe(204);
    const again = (await pull(b, cursor)).body.records.find((r: any) => r.id === plain);
    expect(again.busy).toBeUndefined();
    expect(again.fields.title.v).toBe("Porada");
  });

  it("keeps reminders personal", async () => {
    const a = await h.login("alice"), rd = await h.login("rita"), b = await h.login("bob");
    const c = uid(), e = uid(), mine = uid(), hers = uid();
    await push(a, [calendar(c), event(c, e)]);
    await share(a, c, await meId(rd), "read");
    await share(a, c, await meId(b), "busy");
    const alarm = (id: string, extra: any = {}) => mk("event_alarm", id, c, { event_id: f(e, hl()), offset_min: f(-15, hl()), ...extra });
    expect(status(await push(a, [alarm(mine)]))).toEqual(["applied"]);
    expect(status(await push(rd, [alarm(hers, { urgent: f(true, hl()) })]))).toEqual(["applied"]); // read members set their own
    expect(status(await push(b, [alarm(uid())]))).toEqual(["forbidden"]); // busy does not know what the event is
    expect(status(await push(rd, [mk("event_alarm", mine, c, { offset_min: f(-60, hl(10, "rrrr")) })]))).toEqual(["forbidden"]);
    expect(status(await push(a, [mk("event_alarm", uid(), c, { event_id: f(uid(), hl()) })]))).toEqual(["validation"]);

    const ids = async (s: Session) => (await pull(s)).body.records.filter((r: any) => r.entity === "event_alarm").map((r: any) => r.id);
    expect(await ids(a)).toEqual([mine]);
    expect(await ids(rd)).toEqual([hers]);
  });

  it("members change only their own membership row, owners share and members leave", async () => {
    const a = await h.login("alice"), rd = await h.login("rita"), x = await h.login("xena");
    const c = uid();
    await push(a, [calendar(c)]);
    const ridId = await meId(rd);
    expect((await share(rd, c, await meId(x))).status).toBe(403);
    expect((await share(a, c, ridId)).status).toBe(204);
    expect((await share(a, c, ridId)).status).toBe(409);
    expect((await h.call("GET", `/calendars/${c}/members`, undefined, rd.access_token)).body
      .map((m: any) => `${m.display_name}:${m.role}`)).toEqual(["alice:owner", "rita:read"]);
    expect((await h.call("GET", `/calendars/${c}/members`, undefined, x.access_token)).status).toBe(404);

    const members = (await pull(rd)).body.records.filter((r: any) => r.entity === "calendar_member");
    const own = members.find((m: any) => m.fields.user_id.v === ridId);
    const owners = members.find((m: any) => m.fields.user_id.v !== ridId);
    const r = await push(rd, [
      mk("calendar_member", own.id, c, { hidden: f(true, hl(60_000, "rrrr")), color: f("red", hl(60_000, "rrrr")), default_alarms: f({ timed: [-10], all_day: [] }, hl(60_000, "rrrr")) }),
      mk("calendar_member", own.id, c, { role: f("owner", hl(20, "rrrr")) }),
      mk("calendar_member", owners.id, c, { hidden: f(true, hl(20, "rrrr")) }),
    ]);
    expect(status(r)).toEqual(["applied", "validation", "forbidden"]);

    const cursor = (await pull(rd)).body.next_cursor;
    expect((await h.call("DELETE", `/calendars/${c}/members/${await meId(a)}`, undefined, rd.access_token)).status).toBe(403);
    expect((await h.call("DELETE", `/calendars/${c}/members/${ridId}`, undefined, rd.access_token)).status).toBe(204);
    expect((await pull(rd, cursor)).body.calendar_removed.map((x: any) => x.calendar_id)).toEqual([c]);
    expect(status(await push(rd, [event(c, uid())]))).toEqual(["forbidden"]);
  });

  it("passes a shared calendar to the strongest member when its owner deletes the account", async () => {
    await h.login("root"); // the first account is the admin, who cannot delete the last admin
    const a = await h.login("alice"), rd = await h.login("rita"), w = await h.login("wendy");
    const shared = uid(), alone = uid();
    await push(a, [calendar(shared), calendar(alone, "Jen moje"), event(alone, uid())]);
    await share(a, shared, await meId(rd), "read");
    await share(a, shared, await meId(w), "write");
    expect((await h.call("DELETE", "/me", undefined, a.access_token)).status).toBe(204);
    const cals = (await h.pool.query("select id, owner_id from calendars")).rows;
    expect(cals.map((c: any) => c.id)).toEqual([shared]);
    expect(cals[0].owner_id).toBe(await meId(w));
    expect((await h.pool.query("select count(*)::int n from events")).rows[0].n).toBe(0);
  });

  it("purges calendars, events and reminders 30 days after deletion", async () => {
    const a = await h.login("alice");
    const c = uid(), e = uid(), keep = uid();
    await push(a, [calendar(c), event(c, e), event(c, keep), mk("event_alarm", uid(), c, { event_id: f(e, hl()) })]);
    await push(a, [mk("event", e, c, {}, { deleted: hl(10) })]);
    await h.pool.query("update events set deleted_at = now() - interval '31 days' where id = $1", [e]);
    await runCleanup(h.db, h.dataDir);
    expect((await h.pool.query("select id from events")).rows.map((r: any) => r.id)).toEqual([keep]);
    expect((await h.pool.query("select count(*)::int n from event_alarms")).rows[0].n).toBe(0);
  });
});
