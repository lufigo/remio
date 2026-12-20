import type { DavRequest, DavResponse, DavTransport } from "../src/modules/calendar/caldav/transport.js";

/**
 * A small CalDAV server in memory (RFC 4791 as Radicale and Nextcloud answer it): one user, a principal, a home with
 * calendars, objects with ETags, If-Match and If-None-Match. Enough to drive the client the way a real one would.
 */
export type FakeObject = { etag: string; data: string };
export type FakeCalendar = { name: string; color?: string; comps?: string[]; objects: Map<string, FakeObject>; ctag: number };

export const ORIGIN = "https://dav.example.com";
const PRINCIPAL = "/principals/eva/";
const HOME = "/cal/eva/";

export function fakeCalDav(o: { user?: string; password?: string } = {}) {
  const user = o.user ?? "eva", password = o.password ?? "app-password";
  const cals = new Map<string, FakeCalendar>(); // path of the collection → calendar
  const log: { method: string; path: string; headers: Record<string, string>; body?: string }[] = [];
  let etagSeq = 0;
  let beforePut: ((path: string) => void) | undefined;
  const state = { password };

  const ms = (rs: string[]) => `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/">${rs.join("")}</d:multistatus>`;
  const resp = (href: string, props: string) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
  const out = (status: number, body = "", headers: Record<string, string> = {}, url = ORIGIN): DavResponse => ({ status, body, headers, url });
  const xml = (rs: string[], url: string) => out(207, ms(rs), { "content-type": "application/xml" }, url);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const api = {
    log, cals, state,
    addCalendar(path: string, c: Partial<FakeCalendar> & { name: string }) {
      cals.set(path, { objects: new Map(), ctag: 1, ...c });
    },
    put(calPath: string, name: string, data: string) {
      const c = cals.get(calPath)!;
      c.objects.set(name, { etag: `"e${++etagSeq}"`, data });
      c.ctag++;
    },
    remove(calPath: string, name: string) {
      const c = cals.get(calPath)!;
      c.objects.delete(name);
      c.ctag++;
    },
    get(calPath: string, name: string) { return cals.get(calPath)!.objects.get(name); },
    onBeforePut(fn: ((path: string) => void) | undefined) { beforePut = fn; },
    transport: (async (r: DavRequest) => {
      const u = new URL(r.url);
      if (u.origin !== ORIGIN) throw new Error(`unexpected host ${u.origin}`);
      const path = decodeURIComponent(u.pathname);
      const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      log.push({ method: r.method, path, headers, body: r.body });
      const want = `Basic ${Buffer.from(`${user}:${state.password}`).toString("base64")}`;
      if (headers.authorization !== want) return out(401);
      const slash = path.lastIndexOf("/");
      const colPath = path.slice(0, slash + 1);
      const objName = path.slice(slash + 1);

      if (r.method === "PROPFIND") {
        if (path === "/.well-known/caldav") return out(301, "", { location: PRINCIPAL });
        if (path === "/" || path === PRINCIPAL) {
          return xml([resp(path, `<d:current-user-principal><d:href>${PRINCIPAL}</d:href></d:current-user-principal>`
            + (path === PRINCIPAL ? `<c:calendar-home-set><d:href>${HOME}</d:href></c:calendar-home-set>` : ""))], r.url);
        }
        if (path === HOME) {
          const rs = [resp(HOME, "<d:resourcetype><d:collection/></d:resourcetype>")];
          for (const [p, c] of cals) {
            rs.push(resp(p, `<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>${esc(c.name)}</d:displayname>`
              + (c.color ? `<a:calendar-color>${c.color}</a:calendar-color>` : "") + `<cs:getctag>${c.ctag}</cs:getctag>`
              + `<c:supported-calendar-component-set>${(c.comps ?? ["VEVENT"]).map((x) => `<c:comp name="${x}"/>`).join("")}</c:supported-calendar-component-set>`
              + `<d:current-user-privilege-set><d:privilege><d:read/></d:privilege><d:privilege><d:write/></d:privilege></d:current-user-privilege-set>`));
          }
          return xml(rs, r.url);
        }
        const c = cals.get(path);
        if (c) return xml([resp(path, `<cs:getctag>${c.ctag}</cs:getctag>`)], r.url);
        return out(404);
      }
      if (r.method === "REPORT") {
        const c = cals.get(path);
        if (!c) return out(404);
        if (r.body?.includes("calendar-multiget")) {
          const hrefs = [...r.body.matchAll(/<d:href>([^<]+)<\/d:href>/g)].map((m) => decodeURIComponent(m[1]!));
          return xml(hrefs.flatMap((h) => {
            const x = c.objects.get(h.slice(h.lastIndexOf("/") + 1));
            return x ? [resp(h, `<d:getetag>${x.etag}</d:getetag><c:calendar-data>${esc(x.data)}</c:calendar-data>`)] : [];
          }), r.url);
        }
        return xml([...c.objects].map(([n, x]) => resp(path + n, `<d:getetag>${x.etag}</d:getetag>`)), r.url);
      }
      const c = cals.get(colPath);
      if (!c) return out(404);
      const cur = c.objects.get(objName);
      if (r.method === "GET") return cur ? out(200, cur.data, { etag: cur.etag }) : out(404);
      if (r.method === "PUT") {
        beforePut?.(path);
        const now = c.objects.get(objName);
        if (headers["if-none-match"] === "*" && now) return out(412);
        if (headers["if-match"] && headers["if-match"] !== now?.etag) return out(412);
        const etag = `"e${++etagSeq}"`;
        c.objects.set(objName, { etag, data: r.body ?? "" });
        c.ctag++;
        return out(now ? 204 : 201, "", { etag });
      }
      if (r.method === "DELETE") {
        if (!cur) return out(404);
        if (headers["if-match"] && headers["if-match"] !== cur.etag) return out(412);
        c.objects.delete(objName);
        c.ctag++;
        return out(204);
      }
      return out(405);
    }) as DavTransport,
  };
  return api;
}

/** A VEVENT object; extra lines go into the event as written. */
export function vevent(uid: string, o: { title?: string; start?: string; end?: string; modified?: string; extra?: string[]; overrides?: string[] } = {}) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VEVENT", `UID:${uid}`, "DTSTAMP:20270101T000000Z",
    `DTSTART;TZID=Europe/Prague:${o.start ?? "20270105T100000"}`, `DTEND;TZID=Europe/Prague:${o.end ?? "20270105T110000"}`,
    `SUMMARY:${o.title ?? "Porada"}`, ...(o.modified ? [`LAST-MODIFIED:${o.modified}`] : []), ...(o.extra ?? []), "END:VEVENT",
    ...(o.overrides ?? []), "END:VCALENDAR", "",
  ].join("\r\n");
}
