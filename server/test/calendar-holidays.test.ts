import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { refreshHolidays } from "../src/modules/calendar/holidays.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const noop = { afterWrite: async () => {} } as any;
const year = new Date().getUTCFullYear();

describe.skipIf(!url)("public holidays (D-093)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(async () => { await h.reset(); });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session) => h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, s.access_token);
  const status = (r: any) => r.body.results.map((x: any) => x.status === "rejected" ? x.error.code : x.status);
  const add = (s: Session, body: object) => h.call("POST", "/calendars/holidays", body, s.access_token);
  const events = async (cal: string) => (await h.pool.query(
    "select title, start, \"end\", transparency, notes from events where calendar_id = $1 and deleted_at is null order by start, title", [cal])).rows;

  it("lists regions in the user's language", async () => {
    const a = await h.login("alice");
    const cs = (await h.call("GET", "/calendars/holidays/regions", undefined, a.access_token)).body;
    expect(cs[0]).toEqual({ code: "CZ", name: "Česko" });
    expect(cs.map((r: any) => r.code)).toEqual(["CZ", "SK", "PL", "DE", "AT", "GB", "US"]);
    await h.pool.query(`update users set prefs = prefs || '{"locale":"en"}'::jsonb`);
    expect((await h.call("GET", "/calendars/holidays/regions", undefined, a.access_token)).body[0].name).toBe("Czechia");
  });

  it("makes a read-only calendar of all-day, free holidays from last year to two years ahead", async () => {
    const a = await h.login("alice");
    const r = await add(a, { region: "CZ" });
    expect(r.status).toBe(201);
    const cal = r.body.calendar_id;
    const rows = await events(cal);
    expect(r.body.counts.new).toBe(rows.length);
    expect(rows.length).toBe(4 * 13);
    expect(rows[0].start).toBe(`${year - 1}-01-01`);
    expect(rows.at(-1).start).toBe(`${year + 2}-12-26`);
    const xmas = rows.find((e: any) => e.start === `${year}-12-24`);
    expect(xmas).toMatchObject({ title: "Štědrý den", end: `${year}-12-25`, transparency: "free" });

    const rec = (await pull(a)).body.records.find((x: any) => x.entity === "calendar" && x.id === cal);
    expect(rec.fields).toMatchObject({ name: { v: "Svátky (Česko)" }, kind: { v: "holidays" }, holiday_region: { v: "CZ" } });

    const [{ id: ev }] = (await h.pool.query("select id from events where calendar_id = $1 limit 1", [cal])).rows;
    expect(status(await push(a, [{ change_id: uid(), entity: "event", id: ev, calendar_id: cal, fields: { title: f("x", `${Date.now() + 1000}.0000.aaaa`) } }])))
      .toEqual(["read_only_calendar"]);
    expect((await add(a, { region: "CZ" })).body.code).toBe("holidays_exists");
    expect((await add(a, { region: "XX" })).status).toBe(400);
  });

  it("marks Slovak state holidays that are not days off", async () => {
    const a = await h.login("alice");
    const cal = (await add(a, { region: "SK", name: "Slovensko" })).body.calendar_id;
    const rows = await events(cal);
    const nov17 = rows.find((e: any) => e.start === `${year}-11-17`);
    expect(nov17.notes).toBe("Není dnem pracovního volna.");
    expect(rows.find((e: any) => e.start === `${year}-01-06`).notes).toBe("");
  });

  it("refreshes daily: the owner's language, and nothing re-sent when nothing changed", async () => {
    const a = await h.login("alice");
    const cal = (await add(a, { region: "DE" })).body.calendar_id;
    const seq = async () => (await h.pool.query("select max(seq)::text m from events where calendar_id = $1", [cal])).rows[0].m;
    const before = await seq();
    expect(await refreshHolidays(h.db, noop)).toBe(0);
    expect(await seq()).toBe(before);
    await h.pool.query(`update users set prefs = prefs || '{"locale":"en"}'::jsonb`);
    expect(await refreshHolidays(h.db, noop)).toBe(1);
    expect((await events(cal)).find((e: any) => e.start === `${year}-10-03`).title).toBe("German Unity Day");
    // a calendar made years ago keeps its past years and gets the new ones
    await h.pool.query("update calendars set created_at = now() - interval '3 years' where id = $1", [cal]);
    await refreshHolidays(h.db, noop);
    expect((await events(cal))[0].start).toBe(`${year - 4}-01-01`);
  });

  it("goes with the account", async () => {
    await h.login("root");
    const a = await h.login("alice");
    await add(a, { region: "PL" });
    expect((await h.call("DELETE", "/me", undefined, a.access_token)).status).toBe(204);
    expect((await h.pool.query("select count(*)::int n from calendars where kind = 'holidays'")).rows[0].n).toBe(0);
  });
});
