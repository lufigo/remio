import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, localOf, merge, weekHoursSchema, zonedToUtc } from "../src/modules/calendar/availability.js";
import { bookingOfToken, bookingToken, CODE_RE, configureBookings, newCode, NEW_PER_TYPE_DAILY, RESCHEDULES_MAX, sendBookingMailsDue } from "../src/modules/calendar/bookings.js";
import { clean, crossSite, strings } from "../src/modules/calendar/booking-page.js";
import { logUrl } from "../src/app.js";
import type { InviteMail, Mailer } from "../src/lib/mail.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let tick = 0;
const hl = (dev = "aaaa") => `${Date.now() + 1000}.${String(++tick % 10000).padStart(4, "0")}.${dev}`;
const TZ = "Europe/Prague";
const ALL_DAY = Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((d) => [d, [["08:00", "18:00"]]]));

function fakeMailer(enabled = true) {
  const invites: InviteMail[] = [];
  const m: Mailer & { invites: typeof invites } = { enabled, invites, async send() {}, async invite(x) { invites.push(x); } };
  return m;
}

describe("free time pieces", () => {
  it("converts wall-clock times in a zone, across a DST change", () => {
    expect(new Date(zonedToUtc("2027-01-05", "10:00", TZ)).toISOString()).toBe("2027-01-05T09:00:00.000Z");
    expect(new Date(zonedToUtc("2027-07-05", "10:00", TZ)).toISOString()).toBe("2027-07-05T08:00:00.000Z");
    // 02:30 does not exist on 28 March 2027 in Prague: it moves on by the gap
    expect(new Date(zonedToUtc("2027-03-28", "02:30", TZ)).toISOString()).toBe("2027-03-28T01:30:00.000Z");
    expect(localOf(Date.parse("2027-03-28T01:30:00Z"), TZ)).toMatchObject({ day: "2027-03-28", time: "03:30" });
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(merge([[5, 8], [1, 3], [2, 4], [8, 9]])).toEqual([[1, 4], [5, 9]]);
    // days left out are days off
    expect(weekHoursSchema.safeParse({ 1: [["09:00", "17:00"]] }).success).toBe(true);
    expect(weekHoursSchema.safeParse({ 8: [["09:00", "17:00"]] }).success).toBe(false);
    expect(weekHoursSchema.safeParse({ 1: [["17:00", "09:00"]] }).success).toBe(false);
  });

  it("makes codes and signed booking links", () => {
    configureBookings("k".repeat(32));
    const c = newCode();
    expect(c).toMatch(CODE_RE);
    expect(newCode()).not.toBe(c);
    const id = "0190a1b2-0000-7000-8000-000000000000";
    const t = bookingToken(id);
    expect(bookingOfToken(t)).toBe(id);
    expect(bookingOfToken(t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(logUrl("/b/k7Qm2xT9ab?month=2027-01")).toBe("/b/:code");
    expect(logUrl(`/bm/${t}`)).toBe("/bm/:token");
  });

  it("takes only plain strings from a page, without control characters, and refuses forms from other sites", () => {
    expect(strings({ a: "x", b: ["y", "z"], c: { d: 1 }, e: 5 })).toEqual({ a: "x" });
    expect(strings(["x"])).toEqual({});
    expect(strings("x")).toEqual({});
    expect(clean("Eva\r\nBcc: x\u202eabc")).toBe("Eva  Bcc: xabc");
    expect(clean("a\nb\tc\u0007", true)).toBe("a\nbc");
    const host = "remio.example";
    expect(crossSite({}, host)).toBe(false); // no browser headers: a script, held back by the limits
    expect(crossSite({ "sec-fetch-site": "same-origin" }, host)).toBe(false);
    expect(crossSite({ "sec-fetch-site": "none" }, host)).toBe(false);
    expect(crossSite({ "sec-fetch-site": "cross-site" }, host)).toBe(true);
    expect(crossSite({ "sec-fetch-site": "same-site" }, host)).toBe(true);
    expect(crossSite({ origin: "https://remio.example" }, host)).toBe(false);
    expect(crossSite({ origin: "https://evil.example" }, host)).toBe(true);
    expect(crossSite({ origin: "null" }, host)).toBe(true);
  });
});

/** Free time and booking pages (D-097, D-108). */
describe.skipIf(!url)("free time and booking pages", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  const mail = fakeMailer();
  beforeAll(async () => { h = await setup({ mailer: mail }); });
  beforeEach(async () => {
    await h.reset();
    await h.pool.query("delete from app_settings");
    await h.pool.query("delete from imip_sent");
    mail.invites.length = 0;
  });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any) => ({ change_id: uid(), entity, id, calendar_id, fields });
  const calendar = async (s: Session, name = "Práce") => {
    const c = uid();
    await push(s, [mk("calendar", c, c, { name: f(name, hl()), position: f("a", hl()) })]);
    return c;
  };
  const event = (s: Session, c: string, day: string, from: string, to: string, extra: any = {}) => {
    const id = uid();
    return push(s, [mk("event", id, c, {
      uid: f(`${id}@remio`, hl()), title: f("Tajná porada", hl()), start: f(`${day}T${from}:00`, hl()), start_tz: f(TZ, hl()),
      end: f(`${day}T${to}:00`, hl()), end_tz: f(TZ, hl()), ...extra,
    })]).then(() => id);
  };
  const avail = (s: Session, c: string[], o: any = {}) => h.call("PUT", "/calendar/availability", {
    enabled: true, visibility: "instance", calendar_ids: c, hours: ALL_DAY, timezone: TZ, ...o,
  }, s.access_token);
  const typeOf = (s: Session, c: string, o: any = {}) => h.call("POST", "/booking/types", {
    title: "Konzultace", duration_min: 30, calendar_id: c, notice_min: 0, horizon_days: 120, location_kind: "video",
    location: "https://meet.example/abc", questions: [{ label: "O čem chcete mluvit?", required: true, long: true }], ...o,
  }, s.access_token);
  const page = (method: "GET" | "POST", path: string, body?: Record<string, string>) => h.app.inject({
    method, url: path, payload: body ? new URLSearchParams(body).toString() : undefined,
    headers: body ? { "content-type": "application/x-www-form-urlencoded" } : {},
  });
  // a day well ahead, inside the horizon
  const day = addDays(new Date().toISOString().slice(0, 10), 20);
  const month = day.slice(0, 7);
  const at = (time: string) => zonedToUtc(day, time, TZ);
  const slotsOn = async (code: string, extra = "") => {
    const r = await page("GET", `/b/${code}?month=${month}&day=${day}${extra}`);
    return [...r.body.matchAll(/slot=(\d+)/g)].map((m) => Number(m[1]));
  };
  const book = (code: string, slot: number, email = "eva@example.org", extra: Record<string, string> = {}) =>
    page("POST", `/b/${code}`, { slot: String(slot), tz: TZ, name: "Eva Nováková", email, ...extra });

  async function owner() {
    await h.login("root");
    const a = await h.login("alice");
    const c = await calendar(a);
    expect((await avail(a, [c])).status).toBe(200);
    return { a, c };
  }

  it("shows busy blocks only of people who share them, never titles", async () => {
    const { a, c } = await owner();
    const b = await h.login("bob");
    await event(a, c, day, "10:00", "11:00");
    await event(a, c, day, "12:00", "13:00", { transparency: f("free", hl()) });
    const alice = await meId(a), bob = await meId(b);
    const ask = (s: Session) => h.call("POST", "/calendar/freebusy", {
      user_ids: [alice, bob], from: new Date(at("00:00")).toISOString(), to: new Date(at("23:59")).toISOString(),
    }, s.access_token);
    let r = await ask(b);
    expect(r.status).toBe(200);
    const ofAlice = r.body.users.find((u: any) => u.user_id === alice);
    expect(ofAlice.known).toBe(true);
    expect(ofAlice.busy).toEqual([{ start: new Date(at("10:00")).toISOString(), end: new Date(at("11:00")).toISOString() }]);
    expect(JSON.stringify(r.body)).not.toContain("Tajná");
    expect(r.body.users.find((u: any) => u.user_id === bob)).toMatchObject({ known: true, busy: [] }); // oneself
    // the event being moved does not block itself, but only for someone who takes part in it
    const ten = (await h.pool.query("select id from events where title = 'Tajná porada' and transparency <> 'free'")).rows[0].id;
    const ex = (s: Session) => h.call("POST", "/calendar/freebusy", {
      user_ids: [alice], from: new Date(at("00:00")).toISOString(), to: new Date(at("23:59")).toISOString(), exclude_event_id: ten,
    }, s.access_token);
    expect((await ex(a)).body.users[0].busy).toEqual([]);
    expect((await ex(b)).body.users[0].busy).toHaveLength(1);
    // bob does not share his: alice sees "unknown"
    r = await ask(a);
    expect(r.body.users.find((u: any) => u.user_id === bob)).toMatchObject({ known: false, busy: [] });
    // alice keeps it to herself, or the admin turns it off: unknown again
    await avail(a, [c], { visibility: "nobody" });
    expect((await ask(b)).body.users.find((u: any) => u.user_id === alice).known).toBe(false);
    await avail(a, [c]);
    await h.pool.query("insert into app_settings (key, value) values ('calendar_free_busy', 'off')");
    expect((await ask(b)).body.users.find((u: any) => u.user_id === alice).known).toBe(false);
    // calendars not chosen do not count
    await h.pool.query("delete from app_settings");
    await avail(a, []);
    expect((await ask(b)).body.users.find((u: any) => u.user_id === alice).busy).toEqual([]);
  });

  it("books a free time, sends the confirmation with .ics, moves and cancels on the guest's page", async () => {
    const { a, c } = await owner();
    const t = await typeOf(a, c);
    expect(t.status).toBe(201);
    expect(t.body.code).toMatch(CODE_RE);
    expect(t.body.url).toBe(`http://localhost:3000/b/${t.body.code}`);
    expect(t.body.usable).toBe(true);
    const code = t.body.code as string, q = t.body.questions[0].id as string;

    await event(a, c, day, "10:00", "11:00");
    const slots = await slotsOn(code);
    expect(slots).toContain(at("08:00"));
    expect(slots).toContain(at("09:30"));
    expect(slots).not.toContain(at("10:00"));
    expect(slots).not.toContain(at("10:30"));
    expect(slots).toContain(at("11:00"));

    // the form, then the booking
    const form = await page("GET", `/b/${code}?month=${month}&day=${day}&slot=${at("08:00")}`);
    expect(form.statusCode).toBe(200);
    expect(form.headers["content-security-policy"]).toContain("style-src 'unsafe-inline'");
    expect(form.headers["content-security-policy"]).not.toContain("script-src");
    expect(form.body).toContain('name="email"');
    // a required question left empty
    expect((await book(code, at("08:00"))).body).toContain("Vyplňte prosím");
    const made = await book(code, at("08:00"), "Eva@Example.org", { [`q_${q}`]: "Sdílené kalendáře" });
    expect(made.statusCode).toBe(303);
    const token = /\/bm\/([\w.-]+)\?new=1/.exec(made.headers.location as string)![1]!;
    const id = bookingOfToken(token)!;
    const [bk] = (await h.pool.query("select * from bookings where id = $1", [id])).rows;
    expect(bk).toMatchObject({ status: "confirmed", guest_email: "eva@example.org", guest_tz: TZ });
    const [ev] = (await h.pool.query("select * from events where id = $1", [bk.event_id])).rows;
    expect(ev).toMatchObject({ calendar_id: c, status: "confirmed", start: `${day}T08:00:00`, start_tz: TZ, conference_url: "https://meet.example/abc" });
    expect(ev.notes).toContain("O čem chcete mluvit?: Sdílené kalendáře");
    expect((await h.pool.query("select email, response from event_guests where event_id = $1", [ev.id])).rows).toEqual([{ email: "eva@example.org", response: "accepted" }]);
    // the time is taken now
    expect(await slotsOn(code)).not.toContain(at("08:00"));
    expect((await book(code, at("08:00"), "jan@example.org", { [`q_${q}`]: "x" })).body).toContain("někdo obsadil");

    await sendBookingMailsDue(h.db);
    expect(mail.invites).toHaveLength(1);
    const m = mail.invites[0]!;
    expect(m.to).toBe("eva@example.org");
    expect(m.subject).toBe("Potvrzeno: Konzultace");
    expect(m.fromName).toBe("alice (remio)");
    expect(m.ics!.method).toBe("REQUEST");
    expect(m.ics!.content).toContain(`UID:${ev.id}@remio`);
    expect(m.text).toContain(`/bm/${token}`);
    expect(m.text).toContain("https://meet.example/abc");
    expect(m.text).not.toContain("Sdílené kalendáře"); // nothing the guest typed goes out again

    const mine = await page("GET", `/bm/${token}?new=1`);
    expect(mine.body).toContain("Rezervace je potvrzená");
    expect(mine.body).toContain("Přeplánovat");

    // moving: only a free time, the booking's own time does not block it
    const moved = await page("POST", `/b/${code}`, { slot: String(at("08:30")), tz: TZ, r: token });
    expect(moved.statusCode).toBe(303);
    expect((await h.pool.query("select start, imip_sequence from events where id = $1", [ev.id])).rows[0]).toEqual({ start: `${day}T08:30:00`, imip_sequence: 1 });
    expect((await page("POST", `/b/${code}`, { slot: String(at("10:00")), tz: TZ, r: token })).body).toContain("někdo obsadil");
    // a guest moves a booking only a few times
    await h.pool.query("update bookings set reschedules = $2 where id = $1", [id, RESCHEDULES_MAX]);
    expect((await page("POST", `/b/${code}`, { slot: String(at("09:00")), tz: TZ, r: token })).body).toContain("nejde znovu přesunout");
    expect((await page("GET", `/bm/${token}`)).body).not.toContain("Přeplánovat");
    expect((await page("GET", `/bm/${token}`)).body).toContain("Zrušit rezervaci");
    await h.pool.query("update bookings set reschedules = 1 where id = $1", [id]);
    // the cancel form from another site does nothing
    expect((await h.app.inject({ method: "POST", url: `/bm/${token}`, payload: "action=cancel",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" } })).statusCode).toBe(403);
    // a link of another type's booking does not move anything here
    const other = await typeOf(a, c, { title: "Jiná" });
    expect((await page("GET", `/b/${other.body.code}?r=${token}`)).statusCode).toBe(404);

    // cancelling asks first, then frees the time and tells the host and the guest
    expect((await page("GET", `/bm/${token}?cancel=1`)).body).toContain("Opravdu zrušit");
    expect((await page("POST", `/bm/${token}`, { action: "cancel" })).statusCode).toBe(303);
    expect((await h.pool.query("select status, cancelled_by from bookings where id = $1", [id])).rows[0]).toEqual({ status: "cancelled", cancelled_by: "guest" });
    expect((await h.pool.query("select deleted_at from events where id = $1", [ev.id])).rows[0].deleted_at).not.toBeNull();
    expect(await slotsOn(code)).toContain(at("08:30"));
    mail.invites.length = 0;
    await sendBookingMailsDue(h.db);
    expect(mail.invites.map((x) => x.subject)).toEqual(["Nový čas: Konzultace", "Zrušeno: Konzultace"]);
    expect(mail.invites[1]!.ics!.method).toBe("CANCEL");
    expect((await page("GET", `/bm/${token}`)).body).toContain("Rezervace je zrušená");
  });

  it("holds a request for approval, then approves or declines it", async () => {
    const { a, c } = await owner();
    const t = await typeOf(a, c, { approval: true, questions: [] });
    const code = t.body.code as string;
    const r1 = await book(code, at("09:00"));
    const r2 = await book(code, at("09:30"), "jan@example.org");
    expect([r1.statusCode, r2.statusCode]).toEqual([303, 303]);
    const pending = await h.call("GET", "/bookings?scope=pending", undefined, a.access_token);
    expect(pending.body.map((x: any) => x.guest_email)).toEqual(["eva@example.org", "jan@example.org"]);
    const [first, second] = pending.body;
    expect((await h.pool.query("select status from events where id = $1", [first.event_id])).rows[0].status).toBe("tentative");
    // the waiting request keeps the time blocked
    expect(await slotsOn(code)).not.toContain(at("09:00"));
    await sendBookingMailsDue(h.db);
    expect(mail.invites.map((x) => [x.subject, !!x.ics])).toEqual([["Žádost o schůzku: Konzultace", false], ["Žádost o schůzku: Konzultace", false]]);
    expect((await page("GET", `/bm/${bookingToken(first.id)}?new=1`)).body).toContain("Žádost je odeslaná");

    // someone else cannot decide
    const b = await h.login("bob");
    expect((await h.call("POST", `/bookings/${first.id}/approve`, {}, b.access_token)).status).toBe(404);
    expect((await h.call("POST", `/bookings/${first.id}/approve`, {}, a.access_token)).status).toBe(204);
    expect((await h.call("POST", `/bookings/${first.id}/approve`, {}, a.access_token)).status).toBe(409);
    expect((await h.pool.query("select status from events where id = $1", [first.event_id])).rows[0].status).toBe("confirmed");
    expect((await h.pool.query("select count(*)::int as n from event_guests where event_id = $1", [first.event_id])).rows[0].n).toBe(1);
    expect((await h.call("POST", `/bookings/${second.id}/propose`, {}, a.access_token)).status).toBe(204);
    expect((await h.pool.query("select deleted_at from events where id = $1", [second.event_id])).rows[0].deleted_at).not.toBeNull();
    mail.invites.length = 0;
    await sendBookingMailsDue(h.db);
    expect(mail.invites.map((x) => x.subject)).toEqual(["Potvrzeno: Konzultace", "Vyberte prosím jiný čas: Konzultace"]);
    expect(mail.invites[0]!.ics!.method).toBe("REQUEST");
    expect(mail.invites[1]!.text).toContain(`/b/${code}`);
    expect((await page("GET", `/bm/${bookingToken(second.id)}`)).body).toContain("Žádost nebyla přijata");

    // a host who deletes the event in a calendar cancels the booking
    await h.pool.query("update events set deleted_at = now() where id = $1", [first.event_id]);
    const up = await h.call("GET", "/bookings?scope=upcoming", undefined, a.access_token);
    expect(up.body.find((x: any) => x.id === first.id).status).toBe("cancelled");
  });

  it("replaces the link, limits guests, ignores robots and needs SMTP and the admin switch", async () => {
    const { a, c } = await owner();
    const t = await typeOf(a, c, { questions: [] });
    const old = t.body.code as string;
    const again = await h.call("POST", `/booking/types/${t.body.id}/code`, {}, a.access_token);
    expect(again.body.code).not.toBe(old);
    expect((await page("GET", `/b/${old}`)).statusCode).toBe(404);
    const code = again.body.code as string;
    expect((await page("GET", `/b/${code}`)).statusCode).toBe(200);

    // a filled trap books nothing
    expect((await book(code, at("08:00"), "bot@example.org", { website: "http://spam" })).statusCode).toBe(200);
    expect((await h.pool.query("select count(*)::int as n from bookings")).rows[0].n).toBe(0);
    // three upcoming bookings per address
    for (const time of ["08:00", "08:30", "09:00"]) expect((await book(code, at(time))).statusCode).toBe(303);
    expect((await book(code, at("09:30"))).body).toContain("nejde rezervovat");
    // and a page takes at most so many a day, whatever the addresses; cancelled ones count too
    await h.pool.query("update bookings set status = 'cancelled'");
    await h.pool.query(`insert into bookings (id, type_id, host_id, status, start_utc, end_utc, guest_name, guest_email, guest_tz)
      select gen_random_uuid(), type_id, host_id, 'cancelled', start_utc, end_utc, guest_name, 'x' || n || '@example.org', guest_tz
      from bookings, generate_series(1, ${NEW_PER_TYPE_DAILY - 3}) n limit ${NEW_PER_TYPE_DAILY - 3}`);
    expect((await book(code, at("10:00"), "nova@example.org")).body).toContain("nejde rezervovat");
    await h.pool.query("update bookings set created_at = now() - interval '25 hours'");
    expect((await book(code, at("10:00"), "nova@example.org")).statusCode).toBe(303);

    // a form from another site books nothing; odd values give the form again, not an error
    expect((await h.app.inject({ method: "POST", url: `/b/${code}`, payload: new URLSearchParams({ slot: String(at("11:00")), tz: TZ, name: "X", email: "x@example.org" }).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": "cross-site" } })).statusCode).toBe(403);
    expect((await h.app.inject({ method: "POST", url: `/b/${code}`, payload: { slot: at("11:00"), tz: [TZ], name: ["X"], email: "x@example.org" } })).statusCode).toBe(200);
    expect((await book(code, 1e20)).statusCode).toBe(200);
    expect((await book(code, at("11:00") + 0.5)).statusCode).toBe(200);
    expect((await page("GET", `/b/${code}?tz=${TZ}&tz=UTC&month=a&month=b&r=x&r=y`)).statusCode).toBe(200);
    expect((await h.pool.query("select count(*)::int as n from bookings where guest_email = 'x@example.org'")).rows[0].n).toBe(0);
    // control characters do not reach the host's calendar
    const odd = await book(code, at("11:30"), "odd@example.org", { name: "Eva\u202e\r\nNová" });
    expect(odd.statusCode).toBe(303);
    expect((await h.pool.query("select e.title from bookings b join events e on e.id = b.event_id where b.guest_email = 'odd@example.org'")).rows[0].title).toBe("Konzultace: Eva  Nová");

    // only its owner changes a type
    const b = await h.login("bob");
    expect((await h.call("PATCH", `/booking/types/${t.body.id}`, { enabled: false }, b.access_token)).status).toBe(404);
    expect((await h.call("PATCH", `/booking/types/${t.body.id}`, { enabled: false }, a.access_token)).body.enabled).toBe(false);
    expect((await page("GET", `/b/${code}`)).statusCode).toBe(404);
    await h.call("PATCH", `/booking/types/${t.body.id}`, { enabled: true }, a.access_token);
    await h.pool.query("insert into app_settings (key, value) values ('calendar_bookings', 'off')");
    expect((await page("GET", `/b/${code}`)).statusCode).toBe(404);
    await h.pool.query("delete from app_settings");
  });

  it("asks hosts first; a collective meeting needs every host free", async () => {
    const { a, c } = await owner();
    const b = await h.login("bob");
    const bc = await calendar(b, "Bob");
    const bob = await meId(b);
    const t = await typeOf(a, c, { hosts_mode: "collective", hosts: [bob], questions: [] });
    expect(t.body.hosts).toEqual([{ user_id: bob, name: "bob", status: "pending" }]);
    const code = t.body.code as string;
    await event(b, bc, day, "08:00", "09:00");
    // bob has not agreed: his time does not matter yet
    expect(await slotsOn(code)).toContain(at("08:00"));
    const seen = await h.call("GET", "/booking/types", undefined, b.access_token);
    expect(seen.body.map((x: any) => [x.title, x.mine, x.calendar_id])).toEqual([["Konzultace", false, null]]);
    expect((await h.call("POST", `/booking/types/${t.body.id}/answer`, { accept: true, calendar_id: c }, b.access_token)).status).toBe(400); // not his calendar
    expect((await h.call("POST", `/booking/types/${t.body.id}/answer`, { accept: true, calendar_id: bc }, b.access_token)).status).toBe(200);
    expect(await slotsOn(code)).not.toContain(at("08:00"));
    expect((await book(code, at("09:00"))).statusCode).toBe(303);
    const [bk] = (await h.pool.query("select event_id from bookings")).rows;
    expect((await h.pool.query("select user_id, response, display_calendar_id from event_attendees where event_id = $1", [bk.event_id])).rows)
      .toEqual([{ user_id: bob, response: "accepted", display_calendar_id: bc }]);
    // both see the booking
    expect((await h.call("GET", "/bookings", undefined, b.access_token)).body).toHaveLength(1);
  });

  it("account deletion stops the pages and drops the guests' details", async () => {
    const { a, c } = await owner();
    const t = await typeOf(a, c, { questions: [] });
    expect((await book(t.body.code, at("08:00"))).statusCode).toBe(303);
    expect((await h.call("DELETE", "/me", undefined, a.access_token)).status).toBe(204);
    expect((await page("GET", `/b/${t.body.code}`)).statusCode).toBe(404);
    expect((await h.pool.query("select count(*)::int as n from bookings")).rows[0].n).toBe(0);
    expect((await h.pool.query("select count(*)::int as n from availability")).rows[0].n).toBe(0);
  });

  it("round robin gives the booking to the free host with fewer bookings", async () => {
    const { a, c } = await owner();
    const b = await h.login("bob");
    const bc = await calendar(b, "Bob");
    const bob = await meId(b), alice = await meId(a);
    const t = await typeOf(a, c, { hosts_mode: "round_robin", hosts: [bob], questions: [] });
    await h.call("POST", `/booking/types/${t.body.id}/answer`, { accept: true, calendar_id: bc }, b.access_token);
    const code = t.body.code as string;
    await event(a, c, day, "08:00", "09:00");
    expect((await book(code, at("08:00"))).statusCode).toBe(303); // alice is busy: bob
    expect((await book(code, at("10:00"), "jan@example.org")).statusCode).toBe(303); // both free, bob has one already: alice
    const hosts = (await h.pool.query("select host_id from bookings order by start_utc")).rows.map((r) => r.host_id);
    expect(hosts).toEqual([bob, alice]);
    const [first] = (await h.pool.query("select event_id from bookings where host_id = $1", [bob])).rows;
    expect((await h.pool.query("select calendar_id from events where id = $1", [first.event_id])).rows[0].calendar_id).toBe(bc);
  });
});

// last: a second app reconfigures the module's mail state
describe.skipIf(!url)("booking pages without SMTP", () => {
  it("are not offered", async () => {
    const h = await setup({ mailer: fakeMailer(false) });
    try {
      await h.reset();
      const a = await h.login("alice");
      const c = uid();
      await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [{ change_id: uid(), entity: "calendar", id: c, calendar_id: c, fields: { name: f("P", hl()), position: f("a", hl()) } }] }, a.access_token);
      const t = await h.call("POST", "/booking/types", { title: "X", duration_min: 30, calendar_id: c, timezone: TZ }, a.access_token);
      expect(t.status).toBe(201);
      expect((await h.call("GET", "/booking", undefined, a.access_token)).body.available).toBe(false);
      expect((await h.app.inject({ method: "GET", url: `/b/${t.body.code}` })).statusCode).toBe(404);
    } finally { await h.close(); }
  });
});
