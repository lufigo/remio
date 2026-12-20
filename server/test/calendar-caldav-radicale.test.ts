import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DavTransport } from "../src/modules/calendar/caldav/transport.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

/**
 * Against a real Radicale (D-100), only when RADICALE_URL points at one, e.g. a throwaway container:
 *   docker run -d --rm --name remio-radicale --network <test network> tomsquest/docker-radicale
 *   RADICALE_URL=http://remio-radicale:5232
 * The client speaks https to public hosts only; here a transport maps https://dav.test to the container.
 */
const RADICALE = process.env.RADICALE_URL;
const PUBLIC = "https://dav.test";

const plain = (base: string): DavTransport => (r) => new Promise((resolve, reject) => {
  const u = new URL(r.url);
  const target = new URL(u.pathname + u.search, base);
  const req = request(target, { method: r.method, headers: r.headers }, (res) => {
    const parts: Buffer[] = [];
    res.on("data", (b) => parts.push(b));
    res.on("end", () => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") headers[k] = v.replace(base.replace(/\/$/, ""), PUBLIC);
      resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(parts).toString("utf8"), url: r.url });
    });
  });
  req.on("error", reject);
  req.end(r.body);
});

describe.skipIf(!url || !RADICALE)("CalDAV client against Radicale", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  const t = plain(RADICALE ?? "http://localhost");
  const user = `u${Date.now()}`;
  const col = `/${user}/work/`;
  const raw = (method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
    t({ method, url: PUBLIC + path, body, maxBytes: 1 << 20, headers: { authorization: `Basic ${Buffer.from(`${user}:pw`).toString("base64")}`, ...headers } });

  beforeAll(async () => {
    h = await setup({ davTransport: t });
    await h.reset();
    const mk = await raw("MKCALENDAR", col, `<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:set><d:prop><d:displayname>Práce</d:displayname></d:prop></d:set></c:mkcalendar>`);
    expect(mk.status).toBe(201);
    const put = await raw("PUT", `${col}a.ics`, [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VEVENT", "UID:a@radicale", "DTSTAMP:20270101T000000Z",
      "DTSTART;TZID=Europe/Prague:20270105T100000", "DTEND;TZID=Europe/Prague:20270105T110000", "RRULE:FREQ=WEEKLY;COUNT=4",
      "SUMMARY:Porada", "X-RADICALE-TEST:1", "END:VEVENT", "END:VCALENDAR", "",
    ].join("\r\n"), { "content-type": "text/calendar" });
    expect(put.status).toBe(201);
  });
  afterAll(() => h?.close());

  it("connects, reads, writes back and creates", async () => {
    const s: Session = await h.login("root");
    const acc = await h.call("POST", "/calendars/caldav/accounts", { url: PUBLIC, username: user, password: "pw" }, s.access_token);
    expect(acc.status).toBe(201);
    const remote = acc.body.remote.find((r: any) => r.url === PUBLIC + col);
    expect(remote?.name).toBe("Práce");
    const c = await h.call("POST", `/calendars/caldav/accounts/${acc.body.id}/calendars`, { url: remote.url }, s.access_token);
    expect(c.status).toBe(201);
    expect(c.body.error).toBeNull();
    const cal = c.body.calendar_id;
    const evs = ((await h.call("GET", "/sync/pull?cursor=0&modules=calendar", undefined, s.access_token)).body.records as any[])
      .filter((r) => r.entity === "event" && r.calendar_id === cal);
    expect(evs.map((e) => e.fields.title.v)).toEqual(["Porada"]);

    const hl = () => `${Date.now() + 1000}.0000.aaaa`;
    const n = uid();
    const r = await h.call("POST", "/sync/push", { device_id: s.device_id, changes: [
      { change_id: uid(), entity: "event", id: evs[0].id, calendar_id: cal, fields: { title: f("Porada týmu", hl()) } },
      { change_id: uid(), entity: "event", id: n, calendar_id: cal, fields: { uid: f(`${n}@remio`, hl()), title: f("Nová", hl()),
        start: f("2027-01-06", hl()), end: f("2027-01-07", hl()) } },
    ] }, s.access_token);
    expect(r.body.results.map((x: any) => x.status)).toEqual(["applied", "applied"]);
    await h.pool.query("update calendars set synced_at = now() - interval '2 minutes' where id = $1", [cal]);
    const sync = await h.call("POST", `/calendars/${cal}/caldav/sync`, undefined, s.access_token);
    expect(sync.body.error).toBeNull();
    const a = await raw("GET", `${col}a.ics`);
    expect(a.body).toContain("SUMMARY:Porada týmu");
    expect(a.body).toContain("X-RADICALE-TEST:1");
    expect(a.body).toContain("RRULE:FREQ=WEEKLY;COUNT=4");
    const list = await raw("PROPFIND", col, undefined, { depth: "1" });
    expect(list.body).toMatch(/\.ics/g);
    expect((list.body.match(/<(?:\w+:)?href>[^<]+\.ics</g) ?? []).length).toBe(2);
    expect((await h.call("GET", `/calendars/${cal}/caldav`, undefined, s.access_token)).body.pending).toBe(0);
  });
});
