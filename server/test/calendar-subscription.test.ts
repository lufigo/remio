import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { keyedHash, secretBox } from "../src/lib/secretbox.js";
import { FeedError, httpsFeedFetcher, normalizeFeedUrl, type FeedFetcher } from "../src/modules/calendar/fetch.js";
import { refreshDue } from "../src/modules/calendar/subscriptions.js";
import { safeLookup } from "../src/lib/push/unifiedpush.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

/** A calendar file as a provider would serve it. */
const ics = (name: string, events: { uid: string; title: string; start?: string; rid?: string; rrule?: string }[]) => [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", `X-WR-CALNAME:${name}`,
  ...events.flatMap((e) => [
    "BEGIN:VEVENT", `UID:${e.uid}`, "DTSTAMP:20261201T000000Z",
    ...(e.rid ? [`RECURRENCE-ID;TZID=Europe/Prague:${e.rid}`] : []),
    `DTSTART;TZID=Europe/Prague:${e.start ?? "20261224T100000"}`, "DURATION:PT1H", `SUMMARY:${e.title}`,
    ...(e.rrule ? [`RRULE:${e.rrule}`] : []), "END:VEVENT",
  ]),
  "END:VCALENDAR", "",
].join("\r\n");

/** Files by address, with how often each was asked for; an ETag answers 304 like a real server. */
function fakeWeb() {
  const files = new Map<string, string | Error>();
  const calls: { url: string; etag?: string | null }[] = [];
  const fetcher: FeedFetcher = async (u, o) => {
    calls.push({ url: u, etag: o.etag });
    const body = files.get(u);
    if (body === undefined) throw new FeedError("http", "404", 404);
    if (body instanceof Error) throw body;
    if (Buffer.byteLength(body) > o.maxBytes) throw new FeedError("too_large");
    const etag = `"${body.length}-${body.charCodeAt(body.length - 5)}"`;
    if (o.etag === etag) return { status: "unchanged" };
    return { status: "ok", body, etag, lastModified: null };
  };
  return { files, calls, fetcher };
}

const web = fakeWeb();
let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;
const noop = { afterWrite: async () => {} } as any;

describe.skipIf(!url)("subscribed calendars (D-093)", () => {
  beforeAll(async () => { h = await setup({ feedFetcher: web.fetcher }); });
  beforeEach(async () => {
    await h.reset();
    await h.pool.query("delete from calendar_sources");
    await h.pool.query("delete from app_settings where key like 'calendar_%'");
    web.files.clear();
    web.calls.length = 0;
  });
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session) => h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, s.access_token);
  const status = (r: any) => r.body.results.map((x: any) => x.status === "rejected" ? x.error.code : x.status);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const mk = (entity: string, id: string, calendar_id: string, fields: any, extra: any = {}) =>
    ({ change_id: uid(), entity, id, calendar_id, fields, ...extra });
  const subscribe = (s: Session, body: object) => h.call("POST", "/calendars/subscriptions", body, s.access_token);
  const titles = async (cal: string) => (await h.pool.query(
    "select title from events where calendar_id = $1 and deleted_at is null order by title", [cal])).rows.map((r) => r.title);
  /** Makes every source due now and runs the job once. */
  const tick = async () => {
    await h.pool.query("update calendar_sources set next_fetch_at = now() - interval '1 second'");
    const box = secretBox(key()); // the app made its key in DATA_DIR; the job here uses the same one
    return refreshDue(h.db, { fetcher: web.fetcher, box, key: key() }, noop);
  };
  const key = () => Buffer.from(readFileSync(`${h.dataDir}/calendar.key`, "utf8").trim(), "base64");

  it("subscribes to an address: a read-only calendar named by the file, the address stored encrypted", async () => {
    const a = await h.login("alice");
    web.files.set("https://example.com/svatky.ics", ics("Svátky", [{ uid: "1@x", title: "Štědrý den" }, { uid: "2@x", title: "Vánoce", start: "20261225T000000" }]));
    const r = await subscribe(a, { url: "webcal://example.com/svatky.ics#top" });
    expect(r.status).toBe(201);
    const cal = r.body.calendar_id;
    expect(r.body.counts.new).toBe(2);
    expect(await titles(cal)).toEqual(["Vánoce", "Štědrý den"]);

    const rec = (await pull(a)).body.records.find((x: any) => x.entity === "calendar" && x.id === cal);
    expect(rec.fields.name.v).toBe("Svátky");
    expect(rec.fields.kind.v).toBe("subscription");
    expect(rec.fields.synced_at.v).toBeTruthy();
    expect(rec.fields.sync_error.v).toBeNull();
    const member = (await pull(a)).body.records.find((x: any) => x.entity === "calendar_member" && x.calendar_id === cal);
    expect(member.fields.default_alarms.v).toEqual({ timed: [], all_day: [] }); // nothing rings unless asked

    const row = (await h.pool.query("select url_enc, url_hash from calendar_sources")).rows[0];
    expect(row.url_enc).not.toContain("example.com");
    expect(row.url_hash).toBe(keyedHash(key(), "https://example.com/svatky.ics"));
    expect((await h.call("GET", `/calendars/${cal}/subscription`, undefined, a.access_token)).body)
      .toMatchObject({ url: "https://example.com/svatky.ics", refresh_min: 60, error: null });
  });

  it("refuses edits of its events, keeps personal alarms and the calendar's own name", async () => {
    const a = await h.login("alice");
    web.files.set("https://example.com/a.ics", ics("A", [{ uid: "1@x", title: "Jedna" }]));
    const cal = (await subscribe(a, { url: "https://example.com/a.ics" })).body.calendar_id;
    const [{ id: ev }] = (await h.pool.query("select id from events where calendar_id = $1", [cal])).rows;
    expect(status(await push(a, [mk("event", ev, cal, { title: f("Změna", hl(10)) })]))).toEqual(["read_only_calendar"]);
    expect(status(await push(a, [mk("event", uid(), cal, { uid: f("n@x", hl()), title: f("Nová", hl()), start: f("2026-12-24T10:00:00", hl()), start_tz: f("Europe/Prague", hl()), end: f("2026-12-24T11:00:00", hl()), end_tz: f("Europe/Prague", hl()) })]))).toEqual(["read_only_calendar"]);
    expect(status(await push(a, [mk("event", ev, cal, {}, { deleted: hl(10) })]))).toEqual(["read_only_calendar"]);
    expect(status(await push(a, [mk("event_alarm", uid(), cal, { event_id: f(ev, hl()), offset_min: f(-15, hl()) })]))).toEqual(["applied"]);
    expect(status(await push(a, [mk("calendar", cal, cal, { name: f("Moje svátky", `${Date.now() + 1000}.0000.aaaa`) })]))).toEqual(["applied"]);
    expect(await titles(cal)).toEqual(["Jedna"]);
  });

  it("follows the file: new, changed and removed events, nothing when it did not change", async () => {
    const a = await h.login("alice");
    const u = "https://example.com/team.ics";
    web.files.set(u, ics("Tým", [{ uid: "1@x", title: "Porada", rrule: "FREQ=WEEKLY;COUNT=4" }, { uid: "2@x", title: "Oběd" }]));
    const cal = (await subscribe(a, { url: u })).body.calendar_id;
    const seqOf = async () => (await h.pool.query("select max(seq)::text m from events where calendar_id = $1", [cal])).rows[0].m;

    // unchanged: a 304, and no event or calendar gets a new seq
    const before = await seqOf();
    const calSeq = (await h.pool.query("select seq::text from calendars where id = $1", [cal])).rows[0].seq;
    expect(await tick()).toBe(1);
    expect(web.calls.at(-1)!.etag).toBeTruthy();
    expect(await seqOf()).toBe(before);
    expect((await h.pool.query("select seq::text from calendars where id = $1", [cal])).rows[0].seq).toBe(calSeq);

    web.files.set(u, ics("Tým", [
      { uid: "1@x", title: "Porada týmu", rrule: "FREQ=WEEKLY;COUNT=4" },
      { uid: "1@x", title: "Porada (přesunutá)", rid: "20261231T100000", start: "20261231T140000" },
      { uid: "3@x", title: "Večírek" },
    ]));
    await tick();
    expect(await titles(cal)).toEqual(["Porada (přesunutá)", "Porada týmu", "Večírek"]);
    const over = (await h.pool.query("select series_id, recurrence_id from events where calendar_id = $1 and recurrence_id is not null", [cal])).rows[0];
    const master = (await h.pool.query("select id from events where calendar_id = $1 and uid = '1@x' and recurrence_id is null", [cal])).rows[0];
    expect(over.series_id).toBe(master.id);
    // the removed one is in the trash, purged with the rest after 30 days
    expect((await h.pool.query("select deleted_at from events where calendar_id = $1 and uid = '2@x'", [cal])).rows[0].deleted_at).not.toBeNull();
  });

  it("downloads an address once for everyone, and each subscriber owns a separate calendar", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const u = "https://example.com/shared.ics";
    web.files.set(u, ics("Liga", [{ uid: "1@x", title: "Zápas" }]));
    const ca = (await subscribe(a, { url: u })).body.calendar_id;
    const cb = (await subscribe(b, { url: "webcal://example.com/shared.ics", refresh_min: 30 })).body.calendar_id;
    expect(ca).not.toBe(cb);
    expect((await h.pool.query("select count(*)::int n from calendar_sources")).rows[0].n).toBe(1);
    web.calls.length = 0;
    web.files.set(u, ics("Liga", [{ uid: "1@x", title: "Zápas (posunutý)" }]));
    await tick();
    expect(web.calls.length).toBe(1);
    expect(await titles(ca)).toEqual(["Zápas (posunutý)"]);
    expect(await titles(cb)).toEqual(["Zápas (posunutý)"]);
    // Bob does not see Alice's calendar
    expect((await pull(b)).body.records.some((x: any) => x.calendar_id === ca)).toBe(false);
  });

  it("shows a failed download to members and backs off", async () => {
    const a = await h.login("alice");
    const u = "https://example.com/x.ics";
    web.files.set(u, ics("X", [{ uid: "1@x", title: "Jedna" }]));
    const cal = (await subscribe(a, { url: u })).body.calendar_id;
    web.files.set(u, new FeedError("timeout"));
    await tick();
    const rec = (await pull(a)).body.records.find((x: any) => x.entity === "calendar" && x.id === cal);
    expect(rec.fields.sync_error.v).toBe("timeout");
    expect(await titles(cal)).toEqual(["Jedna"]); // events stay as they were
    const src = (await h.pool.query("select failures, extract(epoch from next_fetch_at - now()) / 60 as wait from calendar_sources")).rows[0];
    expect(src.failures).toBe(1);
    expect(Number(src.wait)).toBeGreaterThan(55);
    await tick();
    const again = (await h.pool.query("select failures, extract(epoch from next_fetch_at - now()) / 60 as wait from calendar_sources")).rows[0];
    expect(Number(again.wait)).toBeGreaterThan(115); // doubled

    web.files.set(u, ics("X", [{ uid: "1@x", title: "Jedna" }]));
    await tick();
    const ok = (await pull(a)).body.records.find((x: any) => x.entity === "calendar" && x.id === cal);
    expect(ok.fields.sync_error.v).toBeNull();
  });

  it("refuses bad addresses, private hosts and files that are not calendars", async () => {
    const a = await h.login("alice");
    expect((await subscribe(a, { url: "http://example.com/a.ics" })).body.code).toBe("invalid_url");
    expect((await subscribe(a, { url: "https://user:pw@example.com/a.ics" })).body.code).toBe("invalid_url");
    expect((await subscribe(a, { url: "ftp://example.com/a.ics" })).body.code).toBe("invalid_url");
    expect((await subscribe(a, { url: "https://127.0.0.1/a.ics" })).body.code).toBe("feed_not_public");
    expect((await subscribe(a, { url: "https://[::1]/a.ics" })).body.code).toBe("feed_not_public");
    expect((await subscribe(a, { url: "https://10.1.2.3/a.ics" })).body.code).toBe("feed_not_public");
    expect((await subscribe(a, { url: "https://example.com/missing.ics" })).body.code).toBe("feed_http");
    web.files.set("https://example.com/page", "<html>hello</html>");
    expect((await subscribe(a, { url: "https://example.com/page" })).body.code).toBe("feed_not_ics");
    expect((await h.pool.query("select count(*)::int n from calendars where kind = 'subscription'")).rows[0].n).toBe(0);
  });

  it("keeps to the admin's switch and limits", async () => {
    const root = await h.login("root");
    const a = await h.login("alice");
    web.files.set("https://example.com/1.ics", ics("1", []));
    web.files.set("https://example.com/2.ics", ics("2", []));
    expect((await h.call("PATCH", "/admin/calendar", { subscriptions_max: 1, refresh_min_min: 120 }, root.access_token)).body)
      .toMatchObject({ external: true, subscriptions_max: 1, refresh_min_min: 120 });
    expect((await subscribe(a, { url: "https://example.com/1.ics", refresh_min: 60 })).status).toBe(400);
    const cal = (await subscribe(a, { url: "https://example.com/1.ics" })).body.calendar_id;
    expect((await subscribe(a, { url: "https://example.com/2.ics" })).body.code).toBe("subscription_limit");
    expect((await h.call("PATCH", `/calendars/${cal}/subscription`, { refresh_min: 60 }, a.access_token)).status).toBe(400);
    expect((await h.call("PATCH", `/calendars/${cal}/subscription`, { refresh_min: 240 }, a.access_token)).body.refresh_min).toBe(240);

    await h.call("PATCH", "/admin/calendar", { external: false }, root.access_token);
    expect((await subscribe(a, { url: "https://example.com/2.ics" })).body.code).toBe("external_disabled");
    web.calls.length = 0;
    expect(await tick()).toBe(0);
    expect(web.calls.length).toBe(0);
  });

  it("gives the address only to its owner and lets members follow a shared subscription", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    web.files.set("https://example.com/secret-token.ics", ics("S", [{ uid: "1@x", title: "Tajné" }]));
    const cal = (await subscribe(a, { url: "https://example.com/secret-token.ics" })).body.calendar_id;
    await h.call("POST", `/calendars/${cal}/members`, { user_id: await meId(b), role: "write" }, a.access_token);
    const got = (await h.call("GET", `/calendars/${cal}/subscription`, undefined, b.access_token)).body;
    expect(got.url).toBeNull();
    expect(JSON.stringify((await pull(b)).body)).not.toContain("secret-token");
    expect((await pull(b)).body.records.filter((x: any) => x.entity === "event").length).toBe(1);
    // a writer is still not allowed to change the subscribed events, nor the refresh
    const [{ id: ev }] = (await h.pool.query("select id from events where calendar_id = $1", [cal])).rows;
    expect(status(await push(b, [mk("event", ev, cal, { title: f("x", hl(10)) })]))).toEqual(["read_only_calendar"]);
    expect((await h.call("PATCH", `/calendars/${cal}/subscription`, { refresh_min: 120 }, b.access_token)).status).toBe(403);
    expect((await h.call("POST", `/calendars/${cal}/subscription/refresh`, {}, b.access_token)).status).toBe(403);
  });

  it("goes with its owner's account, the shared copy too, and the address with the last subscriber", async () => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    web.files.set("https://example.com/a.ics", ics("A", [{ uid: "1@x", title: "Jedna" }]));
    const cal = (await subscribe(a, { url: "https://example.com/a.ics" })).body.calendar_id;
    await h.call("POST", `/calendars/${cal}/members`, { user_id: await meId(b), role: "read" }, a.access_token);
    expect((await h.call("DELETE", "/me", undefined, a.access_token)).status).toBe(204);
    // Bob gets a tombstone, not the subscription
    const rec = (await pull(b)).body.records.find((x: any) => x.entity === "calendar" && x.id === cal);
    expect(rec?.deleted ?? null).not.toBeNull();
    const own = await h.login("carol");
    web.files.set("https://example.com/c.ics", ics("C", []));
    await subscribe(own, { url: "https://example.com/c.ics" });
    expect((await h.call("DELETE", "/me", undefined, own.access_token)).status).toBe(204);
    expect((await h.pool.query("select count(*)::int n from calendars where kind = 'subscription' and deleted_at is null")).rows[0].n).toBe(0);
    // Alice's calendar waits in the trash for 30 days, so only Carol's address is gone
    expect((await h.pool.query("select count(*)::int n from calendar_sources")).rows[0].n).toBe(1);
  });
});

describe("subscription addresses and secrets", () => {
  it("normalizes webcal and refuses what is not public https", () => {
    expect(normalizeFeedUrl(" webcal://Example.com/a.ics#x ")).toBe("https://example.com/a.ics");
    expect(normalizeFeedUrl("webcals://example.com/a.ics")).toBe("https://example.com/a.ics");
    for (const bad of ["http://example.com", "file:///etc/passwd", "https://u:p@example.com/", "nonsense"]) {
      expect(() => normalizeFeedUrl(bad)).toThrow(FeedError);
    }
    for (const priv of ["https://127.0.0.1/", "https://2130706433/", "https://[::ffff:10.0.0.1]/", "https://169.254.169.254/", "https://[fd00::1]/"]) {
      expect(() => normalizeFeedUrl(priv), priv).toThrow(/not public/);
    }
    expect(normalizeFeedUrl("https://1.1.1.1/a")).toBe("https://1.1.1.1/a");
  });

  it("seals and opens, and refuses a changed or foreign box", () => {
    const k = randomBytes(32);
    const box = secretBox(k);
    const sealed = box.seal("https://example.com/private/abc.ics");
    expect(sealed).not.toContain("example");
    expect(box.open(sealed)).toBe("https://example.com/private/abc.ics");
    expect(box.seal("x")).not.toBe(box.seal("x"));
    const b = Buffer.from(sealed.slice(3), "base64");
    b[b.length - 1]! ^= 1;
    expect(() => box.open(`v1.${b.toString("base64")}`)).toThrow();
    expect(() => secretBox(randomBytes(32)).open(sealed)).toThrow();
    expect(keyedHash(k, "a")).not.toBe(keyedHash(randomBytes(32), "a"));
  });

  it("does not connect to a host that resolves to a private address", async () => {
    const lookup = safeLookup([], (async () => [{ address: "127.0.0.1", family: 4 }]) as any);
    const fetch = httpsFeedFetcher({ lookup });
    await expect(fetch("https://calendar.example/a.ics", { maxBytes: 1000 })).rejects.toMatchObject({ code: "not_public" });
  });
});
