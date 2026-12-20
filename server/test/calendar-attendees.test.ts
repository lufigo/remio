import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sendCalendarNotices, SOON_DELAY_MS } from "../src/modules/calendar/notices.js";
import { Notifier } from "../src/modules/sync/notifier.js";
import { f, fakePusher, setup, uid, url, waitFor, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
let notifier: Notifier;
const pusher = fakePusher();
// always newer than the server's own HLCs (a new invitation stamps its answer with the server clock)
let tick = 0;
const hl = (dev = "aaaa") => `${Date.now() + 1000}.${String(++tick % 10000).padStart(4, "0")}.${dev}`;
const T = (c: string) => c.repeat(64);

/** Attendees from remio (D-091): one event, seen by every attendee through the invitation, answered by each. */
describe.skipIf(!url)("event attendees", () => {
  beforeAll(async () => {
    h = await setup({ pusher });
    notifier = new Notifier(h.db, pusher, { minPushGapMs: 0, log: { warn: () => {} } });
  });
  beforeEach(async () => { await h.reset(); pusher.calls.length = 0; pusher.results.clear(); });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0) => h.call("GET", `/sync/pull?cursor=${cursor}&modules=calendar`, undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const status = (r: any) => r.body.results.map((x: any) => (x.status === "rejected" ? x.error.code : x.status));
  const event = (c: string, id: string, fields: any = {}, dev = "aaaa") => mk("event", id, c, {
    uid: f(`${id}@remio`, hl(dev)), title: f("Porada", hl(dev)), start: f("2027-01-05T10:00:00", hl(dev)), start_tz: f("Europe/Prague", hl(dev)),
    end: f("2027-01-05T11:00:00", hl(dev)), end_tz: f("Europe/Prague", hl(dev)), ...fields,
  });
  const invite = (c: string, id: string, e: string, user: string, dev = "aaaa") =>
    mk("event_attendee", id, c, { event_id: f(e, hl(dev)), user_id: f(user, hl(dev)) });
  const records = async (s: Session) => (await pull(s)).body.records as any[];
  const own = async (s: Session) => (await records(s)).find((r) => r.entity === "calendar" && r.fields.kind?.v === "local")!.id as string;
  const alerts = () => pusher.calls.filter((c) => c.kind.type === "calendar");

  /** Alice's calendar with one event, bob invited (not a member of her calendar). */
  async function invited() {
    await h.login("root"); // the first account is the admin, who cannot delete themself
    const a = await h.login("alice"), b = await h.login("bob");
    const c = uid(), e = uid(), att = uid();
    expect(status(await push(a, [mk("calendar", c, c, { name: f("Práce", hl()), position: f("a", hl()) }), event(c, e)]))).toEqual(["applied", "applied"]);
    expect(status(await push(a, [invite(c, att, e, await meId(b))]))).toEqual(["applied"]);
    return { a, b, c, e, att };
  }

  it("lets the attendee see the event through the invitation, answer it and tells them about it", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    await h.call("PUT", `/me/devices/${b.device_id}/push-token`, { provider: "apns", token: T("b") }, b.access_token);
    const c = uid(), e = uid(), att = uid();
    await push(a, [mk("calendar", c, c, { name: f("Práce", hl()), position: f("a", hl()) }), event(c, e, { notes: f("agenda", hl()) })]);
    const before = (await pull(b)).body;
    expect(before.records.find((r: any) => r.id === e)).toBeUndefined();
    expect(status(await push(a, [invite(c, att, e, await meId(b))]))).toEqual(["applied"]);
    await waitFor(() => alerts().length === 1);
    expect(alerts()[0]!.kind.title).toBe("Pozvánka");

    // only what changed since: the event was written before the invitation and comes again
    const after = (await pull(b, before.next_cursor)).body.records;
    const ev = after.find((r: any) => r.id === e);
    expect(ev).toEqual(expect.objectContaining({ calendar_id: c }));
    expect(ev.busy).toBeUndefined();
    expect(ev.fields.notes.v).toBe("agenda");
    const row = after.find((r: any) => r.id === att);
    expect(row.fields.response.v).toBe("needs_action");
    expect(row.fields.invited_by.v).toBe(await meId(a));
    // bob is not a member: the calendar itself does not reach him
    expect(after.find((r: any) => r.entity === "calendar" && r.id === c)).toBeUndefined();

    const mine = await own(b);
    expect(status(await push(b, [mk("event_attendee", att, c, { response: f("accepted", hl("bbbb")), display_calendar_id: f(mine, hl("bbbb")) })]))).toEqual(["applied"]);
    const seen = (await records(a)).find((r) => r.id === att);
    expect(seen.fields.response.v).toBe("accepted");

    const list = await h.call("GET", `/calendars/${c}/events/${e}/attendees`, undefined, b.access_token);
    expect(list.status).toBe(200);
    expect(list.body.organizer.user_id).toBe(await meId(a));
    expect(list.body.attendees).toEqual([expect.objectContaining({ user_id: await meId(b), response: "accepted" })]);
  });

  it("keeps the event and the answers to their owners", async () => {
    const { a, b, c, e, att } = await invited();
    const x = await h.login("xena");
    // the answer is the attendee's alone, and the attendee changes nothing else on the row
    expect(status(await push(a, [mk("event_attendee", att, c, { response: f("declined", hl()) })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [mk("event_attendee", att, c, {}, { deleted: hl("bbbb") })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [mk("event_attendee", att, c, { display_calendar_id: f(c, hl("bbbb")) })]))).toEqual(["validation"]);
    // a stranger sees nothing and answers nothing
    expect(status(await push(x, [mk("event_attendee", att, c, { response: f("accepted", hl("xxxx")) })]))).toEqual(["forbidden"]);
    expect((await records(x)).find((r) => r.id === e || r.id === att)).toBeUndefined();
    expect((await h.call("GET", `/calendars/${c}/events/${e}/attendees`, undefined, x.access_token)).status).toBe(404);
    // nobody invites someone into a calendar they cannot write to, nor the organizer themself, nor twice
    expect(status(await push(x, [invite(c, uid(), e, await meId(x), "xxxx")]))).toEqual(["forbidden"]);
    expect(status(await push(b, [invite(c, uid(), e, await meId(x), "bbbb")]))).toEqual(["forbidden"]);
    expect(status(await push(a, [invite(c, uid(), e, await meId(a))]))).toEqual(["validation"]);
    expect(status(await push(a, [invite(c, uid(), e, await meId(b))]))).toEqual(["conflict"]);
  });

  it("lets the attendee change the event only when the organizer allowed it, and never its privacy or existence", async () => {
    const { a, b, c, e } = await invited();
    expect(status(await push(b, [mk("event", e, c, { title: f("od Boba", hl("bbbb")) })]))).toEqual(["attendee_read_only"]);
    expect(status(await push(a, [mk("event", e, c, { attendees_can_edit: f(true, hl()) })]))).toEqual(["applied"]);
    expect(status(await push(b, [mk("event", e, c, { title: f("od Boba", hl("bbbb")) })]))).toEqual(["applied"]);
    expect(status(await push(b, [mk("event", e, c, { private: f(true, hl("bbbb")) })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [mk("event", e, c, { attendees_can_edit: f(false, hl("bbbb")) })]))).toEqual(["forbidden"]);
    expect(status(await push(b, [mk("event", e, c, {}, { deleted: hl("bbbb") })]))).toEqual(["forbidden"]);
    // an event the attendee is not invited to stays out of reach, even in the same calendar
    const other = uid();
    await push(a, [event(c, other, { attendees_can_edit: f(true, hl()) })]);
    expect(status(await push(b, [mk("event", other, c, { title: f("od Boba", hl("bbbb")) })]))).toEqual(["forbidden"]);
    expect((await h.pool.query("select title from events where id = $1", [e])).rows[0].title).toBe("od Boba");
    // a reader of the calendar who is invited edits as an attendee too
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(b), role: "read" }, a.access_token);
    expect(status(await push(b, [mk("event", e, c, { location: f("Zasedačka", hl("bbbb")) })]))).toEqual(["applied"]);
    expect(status(await push(b, [mk("event", other, c, { title: f("od Boba", hl("bbbb")) })]))).toEqual(["forbidden"]);
  });

  it("gives the attendee their own reminders, which go with the invitation", async () => {
    const { a, b, c, e, att } = await invited();
    const al = uid();
    expect(status(await push(b, [mk("event_alarm", al, c, { event_id: f(e, hl("bbbb")), offset_min: f(-15, hl("bbbb")) })]))).toEqual(["applied"]);
    expect((await records(b)).find((r) => r.id === al)).toBeDefined();
    expect((await records(a)).find((r) => r.id === al)).toBeUndefined();

    const first = (await pull(b)).body;
    expect(status(await push(a, [mk("event_attendee", att, c, {}, { deleted: hl() })]))).toEqual(["applied"]);
    expect((await h.pool.query("select count(*)::int as n from event_alarms where id = $1", [al])).rows[0].n).toBe(0);
    // the attendee learns it from their own row; the event no longer comes to them
    const next = (await pull(b, first.next_cursor)).body.records;
    expect(next.find((r: any) => r.id === att)?.deleted).toBeTruthy();
    expect(status(await push(b, [mk("event_alarm", uid(), c, { event_id: f(e, hl("bbbb")), offset_min: f(-5, hl("bbbb")) })]))).toEqual(["forbidden"]);
    await push(a, [mk("event", e, c, { title: f("Jiná", hl()) })]);
    expect((await pull(b, first.next_cursor)).body.records.find((r: any) => r.id === e)).toBeUndefined();
  });

  it("sends the overrides of an invited series, and an attendee with edit rights may move one occurrence", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const c = uid(), m = uid(), ov = uid();
    await push(a, [
      mk("calendar", c, c, { name: f("Práce", hl()), position: f("a", hl()) }),
      event(c, m, { rrule: f("FREQ=WEEKLY", hl()), attendees_can_edit: f(true, hl()) }),
      event(c, ov, { series_id: f(m, hl()), recurrence_id: f("2027-01-12T10:00:00", hl()), uid: f(`${m}@remio`, hl()),
        start: f("2027-01-12T12:00:00", hl()), end: f("2027-01-12T13:00:00", hl()) }),
    ]);
    await push(a, [invite(c, uid(), m, await meId(b))]);
    const got = await records(b);
    expect(got.filter((r) => r.entity === "event").map((r) => r.id).sort()).toEqual([m, ov].sort());
    const ov2 = uid();
    expect(status(await push(b, [event(c, ov2, { series_id: f(m, hl("bbbb")), recurrence_id: f("2027-01-19T10:00:00", hl("bbbb")),
      uid: f(`${m}@remio`, hl("bbbb")), start: f("2027-01-19T09:00:00", hl("bbbb")), end: f("2027-01-19T10:00:00", hl("bbbb")) }, "bbbb")]))).toEqual(["applied"]);
    // an override is not something to invite to: invitations are for the whole series
    expect(status(await push(a, [invite(c, uid(), ov, await meId(await h.login("xena")))]))).toEqual(["validation"]);
  });

  it("shows who is invited to members who see the event, not to busy ones nor on someone else's private event", async () => {
    const { a, c, e, att } = await invited();
    const r = await h.login("rita"), z = await h.login("zoe");
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(r), role: "read" }, a.access_token);
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(z), role: "busy" }, a.access_token);
    expect((await records(r)).find((x) => x.id === att)).toBeDefined();
    expect((await records(z)).find((x) => x.id === att)).toBeUndefined();
    expect((await h.call("GET", `/calendars/${c}/events/${e}/attendees`, undefined, z.access_token)).status).toBe(404);

    const p = uid(), pa = uid();
    await push(a, [event(c, p, { private: f(true, hl()) }), invite(c, pa, p, await meId(z))]);
    expect((await records(r)).find((x) => x.id === pa)).toBeUndefined();
    // the busy member invited to it sees it in full through the invitation
    const seen = (await records(z)).find((x) => x.id === p);
    expect(seen.busy).toBeUndefined();
    expect(seen.fields.title.v).toBe("Porada");
    // and a write member cannot invite anyone to someone else's private event
    const w = await h.login("wendy");
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(w), role: "write" }, a.access_token);
    expect(status(await push(w, [invite(c, uid(), p, await meId(r), "wwww")]))).toEqual(["forbidden"]);
  });

  it("tells attendees who have not declined about changes of the event", async () => {
    const { a, b, c, e, att } = await invited();
    await h.call("PUT", `/me/devices/${b.device_id}/push-token`, { provider: "apns", token: T("b") }, b.access_token);
    pusher.calls.length = 0;
    await push(a, [mk("event", e, c, { start: f("2027-01-05T09:00:00", hl()) })]);
    await sendCalendarNotices(h.db, notifier, Date.now() + 2 * 3600_000);
    await waitFor(() => alerts().length === 1);
    expect(alerts()[0]!.kind.title).toBe("Změny v kalendáři");

    await push(b, [mk("event_attendee", att, c, { response: f("declined", hl("bbbb")) })]);
    pusher.calls.length = 0;
    await push(a, [mk("event", e, c, { title: f("Přesunuto", hl()) })]);
    await sendCalendarNotices(h.db, notifier, Date.now() + 2 * 3600_000 + SOON_DELAY_MS);
    expect(alerts()).toEqual([]);
  });

  it("refuses invitations in calendars whose events come from elsewhere", async () => {
    const { a, b, c, e } = await invited();
    // the same calendar turned into a subscription: its events come only from the file now (D-093)
    await h.pool.query("update calendars set kind = 'subscription' where id = $1", [c]);
    expect(status(await push(a, [invite(c, uid(), e, await meId(await h.login("xena")))]))).toEqual(["read_only_calendar"]);
    // the attendee still answers an invitation that is already there? no: nothing in such a calendar changes by sync
    expect(status(await push(b, [mk("event_attendee", uid(), c, { event_id: f(e, hl("bbbb")), user_id: f(await meId(b), hl("bbbb")) })]))).toEqual(["forbidden"]);
  });

  it("leaves each attendee their own copy when the organizer deletes the account", async () => {
    const { a, b, c, e } = await invited();
    const mine = await own(b), al = uid();
    await push(b, [mk("event_alarm", al, c, { event_id: f(e, hl("bbbb")), offset_min: f(-30, hl("bbbb")) })]);
    const first = (await pull(b)).body;
    expect((await h.call("DELETE", "/me", undefined, a.access_token)).status).toBe(204);

    const next = (await pull(b, first.next_cursor)).body;
    expect(next.calendar_removed.map((r: any) => r.calendar_id)).toContain(c);
    const copy = next.records.find((r: any) => r.entity === "event" && r.calendar_id === mine);
    expect(copy.fields.title.v).toBe("Porada");
    expect(copy.fields.uid.v).toBe(`${e}@remio`);
    const alarm = next.records.find((r: any) => r.id === al);
    expect(alarm).toEqual(expect.objectContaining({ calendar_id: mine }));
    expect(alarm.fields.event_id.v).toBe(copy.id);
    expect((await h.pool.query("select count(*)::int as n from events where calendar_id = $1", [c])).rows[0].n).toBe(0);
  });

  it("ends the invitations of an attendee who deletes the account", async () => {
    const { a, b, att } = await invited();
    const first = (await pull(a)).body;
    expect((await h.call("DELETE", "/me", undefined, b.access_token)).status).toBe(204);
    const row = (await pull(a, first.next_cursor)).body.records.find((r: any) => r.id === att);
    expect(row.deleted).toBeTruthy();
  });
});
