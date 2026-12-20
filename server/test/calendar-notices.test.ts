import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DIGEST_DELAY_MS, isSoon, sendCalendarNotices, SOON_DELAY_MS } from "../src/modules/calendar/notices.js";
import { Notifier } from "../src/modules/sync/notifier.js";
import { f, fakePusher, setup, uid, url, waitFor, type Session } from "./helpers.js";

const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;
/** Local time in UTC, `o` ms from now, as an event field. */
const at = (o: number) => new Date(now + o).toISOString().slice(0, 19);
const H = 3600_000, D = 24 * H;
const T = (c: string) => c.repeat(64);

describe("isSoon: an occurrence in the next 24 hours (D-095)", () => {
  const row = (start: number, end: number, extra: any = {}) =>
    ({ start: at(start), startTz: "UTC", end: at(end), endTz: "UTC", startUtc: new Date(now + start), endUtc: new Date(now + end), ...extra });
  it("judges single events by their time", () => {
    expect(isSoon(row(2 * H, 3 * H), now)).toBe(true);
    expect(isSoon(row(-1 * H, 1 * H), now)).toBe(true); // happening now
    expect(isSoon(row(-3 * H, -2 * H), now)).toBe(false);
    expect(isSoon(row(2 * D, 2 * D + H), now)).toBe(false);
    expect(isSoon(row(2 * H, 3 * H, { deletedAt: new Date() }), now)).toBe(false);
    expect(isSoon(undefined, now)).toBe(false);
  });
  it("expands a series that spans the window", () => {
    // weekly from 10 days ago: the series range covers today, but an occurrence comes only every 7 days
    const series = (startOffset: number) => row(startOffset, startOffset + H, { rrule: "FREQ=WEEKLY", endUtc: null });
    expect(isSoon(series(-7 * D + 3 * H), now)).toBe(true); // next one in 3 hours
    expect(isSoon(series(-10 * D), now)).toBe(false); // next one in 4 days
  });
});

describe.skipIf(!url)("calendar change notices (D-095)", () => {
  const pusher = fakePusher();
  let h: Awaited<ReturnType<typeof setup>>;
  let notifier: Notifier;
  beforeAll(async () => {
    h = await setup({ pusher });
    notifier = new Notifier(h.db, pusher, { minPushGapMs: 0, log: { warn: () => {} } });
  });
  beforeEach(async () => { await h.reset(); pusher.calls.length = 0; pusher.results.clear(); });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session) => h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const register = (s: Session, token: string) => h.call("PUT", `/me/devices/${s.device_id}/push-token`, { provider: "apns", token }, s.access_token);
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) => ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const event = (cal: string, id: string, start: number, title = "Porada") => mk("event", id, cal, {
    uid: f(`${id}@remio`, hl()), title: f(title, hl()), start: f(at(start), hl()), start_tz: f("UTC", hl()), end: f(at(start + H), hl()), end_tz: f("UTC", hl()),
  });
  const myMembership = async (s: Session, c: string) => {
    const me = await meId(s);
    return (await pull(s)).body.records.find((r: any) => r.entity === "calendar_member" && r.calendar_id === c && r.fields.user_id?.v === me);
  };
  const alerts = () => pusher.calls.filter((c) => c.kind.type === "calendar");
  /** A shared calendar of alice where bob, with a push token, turned notices on. */
  const shared = async (notify = true) => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    await register(b, T("b"));
    const c = uid();
    await push(a, [mk("calendar", c, c, { name: f("Práce", hl()), position: f("a", hl()) })]);
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(b), role: "read" }, a.access_token);
    await waitFor(() => alerts().length === 1); // the share itself
    pusher.calls.length = 0;
    if (notify) {
      const m = await myMembership(b, c);
      expect((await push(b, [mk("calendar_member", m.id, c, { notify_changes: f(true, hl(60_000, "bbbb")) })])).body.results[0].error).toBeUndefined();
    }
    return { a, b, c };
  };

  it("tells a member about a share at once, with generic text", async () => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    await register(b, T("b"));
    const c = uid();
    await push(a, [mk("calendar", c, c, { name: f("Tajný projekt", hl()), position: f("a", hl()) })]);
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(b), role: "busy" }, a.access_token);
    await waitFor(() => alerts().length === 1);
    expect(alerts()[0]).toMatchObject({ token: T("b"), kind: { type: "calendar", title: "Sdílený kalendář", body: "Někdo s tebou sdílí kalendář." } });
    expect(JSON.stringify(pusher.calls)).not.toContain("Tajný projekt");
  });

  it("sends a change in the next 24 hours within a minute, to members who turned it on, never to the author", async () => {
    const { a, c } = await shared();
    const e = uid();
    await push(a, [event(c, e, 3 * H, "Schůzka s klientem")]);
    await push(a, [mk("event", e, c, { title: f("Schůzka s klientem (posunuto)", hl(10)) })]); // the same event again: one notice
    const due = (await h.pool.query("select user_id, due_at from calendar_notices")).rows;
    expect(due).toHaveLength(1);
    expect(due[0].user_id).toBe(await meId((await h.login("bob"))));
    expect(due[0].due_at.getTime() - Date.now()).toBeLessThanOrEqual(SOON_DELAY_MS);

    await sendCalendarNotices(h.db, notifier);
    expect(alerts()).toHaveLength(0); // not yet due
    await sendCalendarNotices(h.db, notifier, Date.now() + SOON_DELAY_MS + 1000);
    expect(alerts()).toEqual([{ provider: "apns", token: T("b"), kind: { type: "calendar", title: "Změny v kalendáři", body: "Ve sdíleném kalendáři se změnila 1 událost." } }]);
    expect(JSON.stringify(pusher.calls)).not.toContain("klient");
    expect((await h.pool.query("select count(*)::int n from calendar_notices")).rows[0].n).toBe(0);
  });

  it("groups later changes and sends them with the next urgent one", async () => {
    const { a, c } = await shared();
    await push(a, [event(c, uid(), 10 * D), event(c, uid(), 20 * D)]);
    await sendCalendarNotices(h.db, notifier, Date.now() + SOON_DELAY_MS + 1000);
    expect(alerts()).toHaveLength(0); // waiting for the digest
    await push(a, [event(c, uid(), 2 * H)]);
    await sendCalendarNotices(h.db, notifier, Date.now() + SOON_DELAY_MS + 1000);
    expect(alerts().map((x) => x.kind)).toEqual([{ type: "calendar", title: "Změny v kalendáři", body: "Ve sdíleném kalendáři se změnily 3 události." }]);
  });

  it("sends the digest after an hour", async () => {
    const { a, c } = await shared();
    const ids = Array.from({ length: 6 }, () => uid());
    await push(a, ids.map((id, i) => event(c, id, (10 + i) * D)));
    await sendCalendarNotices(h.db, notifier, Date.now() + DIGEST_DELAY_MS - 60_000);
    expect(alerts()).toHaveLength(0);
    await sendCalendarNotices(h.db, notifier, Date.now() + DIGEST_DELAY_MS + 1000);
    expect(alerts()[0]!.kind).toMatchObject({ body: "Ve sdíleném kalendáři se změnilo 6 událostí." });
  });

  it("stays quiet for members who did not turn it on, or turned it off before the push", async () => {
    const { a, b, c } = await shared(false);
    await push(a, [event(c, uid(), 2 * H)]);
    expect((await h.pool.query("select count(*)::int n from calendar_notices")).rows[0].n).toBe(0);

    const m = await myMembership(b, c);
    await push(b, [mk("calendar_member", m.id, c, { notify_changes: f(true, hl(60_000, "bbbb")) })]);
    await push(a, [event(c, uid(), 2 * H)]);
    await push(b, [mk("calendar_member", m.id, c, { notify_changes: f(false, hl(120_000, "bbbb")) })]);
    await sendCalendarNotices(h.db, notifier, Date.now() + SOON_DELAY_MS + 1000);
    expect(alerts()).toHaveLength(0);
    expect((await h.pool.query("select count(*)::int n from calendar_notices")).rows[0].n).toBe(0);
  });

  it("counts an import and its undo as changes", async () => {
    const { a, c } = await shared();
    const ics = (n: number) => ["BEGIN:VCALENDAR", "VERSION:2.0",
      ...Array.from({ length: n }, (_, i) => [`BEGIN:VEVENT`, `UID:imp${i}@example`, `DTSTART:${at(2 * H + i * H).replace(/[-:]/g, "")}Z`, `DURATION:PT30M`, `SUMMARY:I${i}`, "END:VEVENT"]).flat(),
      "END:VCALENDAR", ""].join("\r\n");
    const done = (await h.call("POST", `/calendars/${c}/import`, { ics: ics(3) }, a.access_token)).body;
    expect(done.counts.new).toBe(3);
    await sendCalendarNotices(h.db, notifier, Date.now() + SOON_DELAY_MS + 1000);
    expect(alerts().map((x) => x.kind.type === "calendar" && x.kind.body)).toEqual(["Ve sdíleném kalendáři se změnily 3 události."]);

    pusher.calls.length = 0;
    await h.call("POST", `/calendars/${c}/import/${done.import_id}/undo`, {}, a.access_token);
    await sendCalendarNotices(h.db, notifier, Date.now() + SOON_DELAY_MS + 1000);
    expect(alerts()).toHaveLength(1);
  });
});
