import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { guestOfToken, guestToken, imipChange, sendImipDue, whenText } from "../src/modules/calendar/imip.js";
import type { InviteMail, Mailer } from "../src/lib/mail.js";
import { logUrl } from "../src/app.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let tick = 0;
const hl = (dev = "aaaa") => `${Date.now() + 1000}.${String(++tick % 10000).padStart(4, "0")}.${dev}`;

function fakeMailer(enabled = true) {
  const invites: InviteMail[] = [];
  const m: Mailer & { invites: typeof invites; fail: boolean } = {
    enabled, invites, fail: false,
    async send() {},
    async invite(x) { if (m.fail) throw new Error("smtp down"); invites.push(x); },
  };
  return m;
}

describe("iMIP pieces", () => {
  it("classifies event changes guests hear about", () => {
    const ev = { start: "2027-01-05T10:00:00", end: "2027-01-05T11:00:00", location: "A", title: "x", notes: "", status: "confirmed", exdates: [] };
    expect(imipChange(ev, { title: "y", notes: "n" }, false)).toBeNull();
    expect(imipChange(ev, { location: "A" }, false)).toBeNull();
    expect(imipChange(ev, { location: "B" }, false)).toBe("REQUEST");
    expect(imipChange(ev, { exdates: ["2027-01-12T10:00:00"] }, false)).toBe("REQUEST");
    expect(imipChange(ev, { deletedAt: new Date() }, false)).toBe("CANCEL");
    expect(imipChange(ev, { deletedAt: new Date() }, true)).toBe("REQUEST"); // one occurrence goes, the series stays
    expect(imipChange(ev, { deletedAt: null }, false)).toBe("REQUEST");
    expect(imipChange(ev, { status: "cancelled" }, false)).toBe("CANCEL");
    expect(imipChange(undefined, { start: "x" }, false)).toBeNull();
    expect(imipChange(undefined, { start: "x" }, true)).toBe("REQUEST");
  });

  it("writes the time as people read it", () => {
    expect(whenText({ start: "2027-01-05T10:00:00", end: "2027-01-05T11:30:00", startTz: "Europe/Prague", rrule: null }, "cs"))
      .toBe("úterý 5. ledna 2027, 10:00–11:30 (Europe/Prague)");
    expect(whenText({ start: "2027-01-05", end: "2027-01-07", startTz: null, rrule: "FREQ=WEEKLY" }, "en"))
      .toBe("Tuesday, 5 January 2027 – Wednesday, 6 January 2027, repeats");
  });

  it("masks guest links in logs", () => {
    expect(logUrl("/i/0190a1b2-0000-7000-8000-000000000000.abcDEF_-?r=accepted")).toBe("/i/:token");
  });
});

/** Invitations by e-mail (D-107): guests outside remio get iMIP mail and answer on a public page. */
describe.skipIf(!url)("event guests", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  const mail = fakeMailer();
  beforeAll(async () => { h = await setup({ mailer: mail }); });
  beforeEach(async () => {
    await h.reset();
    await h.pool.query("delete from app_settings");
    await h.pool.query("delete from imip_sent");
    mail.invites.length = 0; mail.fail = false;
  });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0) => h.call("GET", `/sync/pull?cursor=${cursor}&modules=calendar`, undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const status = (r: any) => r.body.results.map((x: any) => (x.status === "rejected" ? x.error.code : x.status));
  const event = (c: string, id: string, fields: any = {}) => mk("event", id, c, {
    uid: f(`${id}@remio`, hl()), title: f("Porada", hl()), start: f("2027-01-05T10:00:00", hl()), start_tz: f("Europe/Prague", hl()),
    end: f("2027-01-05T11:00:00", hl()), end_tz: f("Europe/Prague", hl()), location: f("Zasedačka", hl()), ...fields,
  });
  const guest = (c: string, id: string, e: string, email: string, name?: string) =>
    mk("event_guest", id, c, { event_id: f(e, hl()), email: f(email, hl()), ...(name ? { name: f(name, hl()) } : {}) });
  const later = (min = 2) => new Date(Date.now() + min * 60_000);
  const page = (method: "GET" | "POST", token: string, q = "", body?: string) => h.app.inject({
    method, url: `/i/${token}${q}`, payload: body,
    headers: body ? { "content-type": "application/x-www-form-urlencoded" } : {},
  });

  async function withGuest() {
    await h.login("root");
    const a = await h.login("alice");
    const c = uid(), e = uid(), g = uid();
    expect(status(await push(a, [mk("calendar", c, c, { name: f("Práce", hl()), position: f("a", hl()) }), event(c, e)]))).toEqual(["applied", "applied"]);
    expect(status(await push(a, [guest(c, g, e, " Eva@Example.org ", "Eva")]))).toEqual(["applied"]);
    return { a, c, e, g };
  }

  async function withGuest2(a: Session) {
    const c = uid(), e = uid(), g = uid();
    await push(a, [mk("calendar", c, c, { name: f("Další", hl()), position: f("b", hl()) }), event(c, e), guest(c, g, e, "jan@example.org")]);
    return { c, e, g };
  }

  it("mails an invitation with the event, answers on the page and shows the answer to the organizer", async () => {
    const { a, c, e, g } = await withGuest();
    // the e-mail waits for a quiet minute
    await sendImipDue(h.db);
    expect(mail.invites).toHaveLength(0);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(1);
    const m = mail.invites[0]!;
    expect(m.to).toBe("eva@example.org");
    expect(m.subject).toBe("Pozvánka: Porada");
    expect(m.ics!.method).toBe("REQUEST");
    expect(m.ics!.content).toContain("METHOD:REQUEST");
    expect(m.ics!.content).toContain(`UID:${e}@remio`);
    expect(m.ics!.content.replace(/\r\n /g, "")).toMatch(/ATTENDEE;CN="Eva";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:eva@example.org/);
    expect(m.ics!.content).toContain("ORGANIZER;CN=");
    expect(m.text).toContain("Kde: Zasedačka");
    const link = /Přijmout: (\S+)\?r=accepted/.exec(m.text)![1]!;
    const token = link.split("/i/")[1]!;
    expect(guestOfToken(token)).toBe(g);
    expect(guestOfToken(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"))).toBeNull();

    // opening the link only marks the choice; a mail app's preview writes nothing
    const view = await page("GET", token, "?r=accepted");
    expect(view.statusCode).toBe(200);
    // the page's own policy: inline styles only, not the web app's (which would block them)
    expect(view.headers["content-security-policy"]).toContain("style-src 'unsafe-inline'");
    expect(view.headers["content-security-policy"]).not.toContain("script-src");
    expect(view.headers["x-frame-options"]).toBe("DENY");
    expect(view.body).toContain("Porada");
    expect(view.body).toContain("Potvrďte odpověď");
    expect((await h.pool.query("select response from event_guests where id = $1", [g])).rows[0].response).toBe("needs_action");

    const before = (await pull(a)).body.next_cursor;
    const answer = await page("POST", token, "", "response=accepted");
    expect(answer.statusCode).toBe(200);
    expect(answer.body).toContain("Odpověď je uložená");
    const rec = (await pull(a, before)).body.records.find((r: any) => r.id === g);
    expect(rec.fields.response.v).toBe("accepted");
    expect(rec.fields.email.v).toBe("eva@example.org");
    // the answer can change
    await page("POST", token, "", "response=declined");
    expect((await h.pool.query("select response from event_guests where id = $1", [g])).rows[0].response).toBe("declined");
    // nobody else sets it through sync
    expect(status(await push(a, [mk("event_guest", g, c, { response: f("accepted", hl()) })]))).toEqual(["validation"]);
    expect((await page("GET", "x".repeat(10))).statusCode).toBe(410);
  });

  it("sends an update for a new time or place, nothing for a new title, and a cancellation when the event goes", async () => {
    const { a, c, e } = await withGuest();
    await sendImipDue(h.db, undefined, later());
    expect(status(await push(a, [mk("event", e, c, { title: f("Porada týmu", hl()), notes: f("x", hl()) })]))).toEqual(["applied"]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(1);

    // two quick changes make one e-mail
    await push(a, [mk("event", e, c, { start: f("2027-01-05T14:00:00", hl()), end: f("2027-01-05T15:00:00", hl()) })]);
    await push(a, [mk("event", e, c, { location: f("Online", hl()) })]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(2);
    const up = mail.invites[1]!;
    expect(up.subject).toBe("Změna: Porada týmu");
    expect(up.ics!.content).toContain("SEQUENCE:2");
    expect(up.ics!.content).toContain("LOCATION:Online");

    await push(a, [mk("event", e, c, {}, { deleted: hl() })]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(3);
    const off = mail.invites[2]!;
    expect(off.ics!.method).toBe("CANCEL");
    expect(off.ics!.content).toContain("METHOD:CANCEL");
    expect(off.ics!.content).toContain("STATUS:CANCELLED");
    expect(off.ics!.content).toContain("SEQUENCE:3");
    expect(off.text).not.toContain("/i/");
    // the page says the invitation is over
    const token = /\/i\/(\S+)\?r=/.exec(mail.invites[0]!.text)![1]!;
    expect((await page("GET", token)).statusCode).toBe(410);
  });

  it("tells a removed guest, and not one who declined", async () => {
    const { a, c, e, g } = await withGuest();
    const g2 = uid();
    await push(a, [guest(c, g2, e, "jan@example.org")]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites.map((m) => m.to).sort()).toEqual(["eva@example.org", "jan@example.org"]);
    await page("POST", guestToken(g2), "", "response=declined");
    await push(a, [mk("event_guest", g, c, {}, { deleted: hl() }), mk("event_guest", g2, c, {}, { deleted: hl() })]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(3);
    expect(mail.invites[2]).toEqual(expect.objectContaining({ to: "eva@example.org", subject: "Zrušeno: Porada" }));
    expect(mail.invites[2]!.text).toContain("odebral");
    expect((await page("GET", guestToken(g))).statusCode).toBe(410);
  });

  it("lets only those who change the calendar invite, only in local calendars, within the limits", async () => {
    const { a, c, e } = await withGuest();
    const r = await h.login("rita");
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(r), role: "read" }, a.access_token);
    expect(status(await push(r, [guest(c, uid(), e, "x@example.org")]))).toEqual(["forbidden"]);
    // a reader sees the guests, a busy member does not
    const z = await h.login("zora");
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(z), role: "busy" }, a.access_token);
    const seen = (await pull(r)).body.records.filter((x: any) => x.entity === "event_guest");
    expect(seen).toHaveLength(1);
    const hidden = (await pull(z)).body.records.filter((x: any) => x.entity === "event_guest");
    expect(hidden.every((x: any) => !x.fields)).toBe(true);

    expect(status(await push(a, [guest(c, uid(), e, "not an address")]))).toEqual(["validation"]);
    expect(status(await push(a, [guest(c, uid(), e, "eva@example.org")]))).toEqual(["already_invited"]);
    const many = Array.from({ length: 49 }, (_, i) => guest(c, uid(), e, `g${i}@example.org`));
    expect(status(await push(a, many)).every((s: string) => s === "applied")).toBe(true);
    expect(status(await push(a, [guest(c, uid(), e, "over@example.org")]))).toEqual(["too_many_guests"]);

    const info = await h.call("GET", "/calendar/invitations", undefined, a.access_token);
    expect(info.body).toEqual({ enabled: true, guests_max: 50, daily_max: 100, used_today: 50 });
  });

  it("stops at 100 e-mails a day and when the admin switches invitations off", async () => {
    const { a, c, e } = await withGuest();
    const aid = await meId(a);
    await h.pool.query(`insert into imip_sent (organizer_id) select $1 from generate_series(1, 99)`, [aid]);
    const e2 = uid();
    await push(a, [event(c, e2)]);
    expect(status(await push(a, [guest(c, uid(), e2, "x@example.org")]))).toEqual(["mail_limit"]);

    const root = await h.login("root");
    expect((await h.call("PATCH", "/admin/calendar", { imip: false }, root.access_token)).body.imip).toBe(false);
    expect(status(await push(a, [guest(c, uid(), e, "y@example.org")]))).toEqual(["imip_disabled"]);
    // what is queued waits while invitations are off
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(0);
    expect((await h.call("GET", "/calendar/invitations", undefined, a.access_token)).body.enabled).toBe(false);
  });

  it("says who sent it, and gives out the organizer's address only when it is verified", async () => {
    const { a } = await withGuest();
    const aid = await meId(a);
    await h.pool.query("update users set email = 'alice@example.org', email_verified_at = null where id = $1", [aid]);
    await sendImipDue(h.db, undefined, later());
    const m = mail.invites[0]!;
    expect(m.fromName).toMatch(/ \(remio\)$/);
    expect(m.replyTo).toBeUndefined();
    expect(m.ics!.content).not.toContain("alice@example.org");
    expect(m.text).toMatch(/Odesláno serverem remio https?:\/\/\S+ za uživatele /);

    await h.pool.query("update users set email_verified_at = now() where id = $1", [aid]);
    await h.pool.query("update imip_outbox set due_at = now()");
    const { c, e } = await withGuest2(a);
    void c; void e;
    await sendImipDue(h.db, undefined, later());
    const m2 = mail.invites[1]!;
    expect(m2.replyTo).toBe("alice@example.org");
    expect(m2.text).toContain("<alice@example.org>");
  });

  it("keeps a blocked organizer from sending or collecting answers", async () => {
    const { a, c, e, g } = await withGuest();
    await h.pool.query("update users set status = 'blocked' where id = $1", [await meId(a)]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(0);
    expect((await page("GET", guestToken(g))).statusCode).toBe(410);
    // a change by someone else queues nothing in the blocked account's name
    await h.pool.query("delete from imip_outbox");
    const w = await h.login("wendy");
    await h.pool.query("insert into calendar_members (id, calendar_id, user_id, role, position) values (gen_random_uuid(), $1, $2, 'write', 'b')", [c, await meId(w)]);
    expect(status(await push(w, [mk("event", e, c, { location: f("Jinde", hl()) })]))).toEqual(["applied"]);
    expect((await h.pool.query("select count(*)::int as n from imip_outbox")).rows[0].n).toBe(0);
  });

  it("sends one address at most 10 e-mails a day and waits for organizers over their limit", async () => {
    const { a } = await withGuest();
    const aid = await meId(a);
    await h.pool.query(`insert into imip_sent (organizer_id, recipient) select $1, 'eva@example.org' from generate_series(1, 10)`, [aid]);
    await sendImipDue(h.db, undefined, later());
    expect(mail.invites).toHaveLength(0);
    expect((await h.pool.query("select count(*)::int as n from imip_outbox where due_at > now() + interval '50 minutes'")).rows[0].n).toBe(1);
    // an organizer at the limit is not even picked: others go first
    await h.pool.query("delete from imip_sent");
    await h.pool.query(`insert into imip_sent (organizer_id) select $1 from generate_series(1, 100)`, [aid]);
    await sendImipDue(h.db, undefined, later(120));
    expect(mail.invites).toHaveLength(0);
  });

  it("retries a failed e-mail later", async () => {
    await withGuest();
    mail.fail = true;
    await sendImipDue(h.db, undefined, later());
    const [row] = (await h.pool.query("select attempts, due_at from imip_outbox")).rows;
    expect(row.attempts).toBe(1);
    mail.fail = false;
    await sendImipDue(h.db, undefined, later(5));
    expect(mail.invites).toHaveLength(1);
    expect((await h.pool.query("select count(*)::int as n from imip_outbox")).rows[0].n).toBe(0);
  });

  it("escapes the event on the page", async () => {
    const { a, c, e, g } = await withGuest();
    await push(a, [mk("event", e, c, { title: f(`<script>alert(1)</script>`, hl()) })]);
    const r = await page("GET", guestToken(g));
    expect(r.body).not.toContain("<script>");
    expect(r.body).toContain("&#60;script&#62;");
  });
});

describe.skipIf(!url)("event guests without SMTP", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { h = await setup({ mailer: fakeMailer(false) }); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  it("refuses guests", async () => {
    await h.login("root");
    const a = await h.login("alice");
    const c = uid(), e = uid();
    const ch = (entity: string, id: string, fields: any) => ({ change_id: uid(), entity, id, calendar_id: c, fields });
    await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [
      ch("calendar", c, { name: f("Práce", hl()), position: f("a", hl()) }),
      ch("event", e, { uid: f("x@y", hl()), start: f("2027-01-05T10:00:00", hl()), end: f("2027-01-05T11:00:00", hl()) }),
    ] }, a.access_token);
    const r = await h.call("POST", "/sync/push", { device_id: a.device_id, changes: [ch("event_guest", uid(), { event_id: f(e, hl()), email: f("x@example.org", hl()) })] }, a.access_token);
    expect(r.body.results[0].error.code).toBe("imip_disabled");
  });
});
