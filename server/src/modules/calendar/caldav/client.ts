import { CalDavError, normalizeDavUrl, type DavResponse, type DavTransport } from "./transport.js";
import { APPLE, CALDAV, CS, DAV, find, first, multistatus, textOf, XmlError, xmlEscape, type El } from "./xml.js";

/** The protocol side of the CalDAV client (RFC 4791, 6764): discovery, listing, reading and writing objects. */
export type Creds = { username: string; password: string };
export type Dav = { t: DavTransport; creds: Creds; maxBytes: number };
export type RemoteCalendar = { url: string; name: string; color: string | null; ctag: string | null; readOnly: boolean };
export type RemoteObject = { href: string; etag: string | null; data: string };

const XML = { "content-type": "application/xml; charset=utf-8" };
const MULTIGET_BATCH = 50;

const auth = (c: Creds) => `Basic ${Buffer.from(`${c.username}:${c.password}`, "utf8").toString("base64")}`;

async function call(d: Dav, method: string, url: string, o: { headers?: Record<string, string>; body?: string } = {}): Promise<DavResponse> {
  const r = await d.t({ method, url, headers: { authorization: auth(d.creds), ...o.headers }, body: o.body, maxBytes: d.maxBytes });
  if (r.status === 401) throw new CalDavError("auth", "the server did not accept the user name or password", 401);
  if (r.status === 403) throw new CalDavError("forbidden", "the server refused the request", 403);
  return r;
}

function parse(r: DavResponse) {
  if (r.status !== 207) throw new CalDavError(r.status === 404 ? "not_found" : "http", `the server answered ${r.status}`, r.status);
  try { return multistatus(r.body); } catch (e) {
    if (e instanceof XmlError) throw new CalDavError("not_caldav", `not a WebDAV answer: ${e.message}`);
    throw e;
  }
}

const propfind = (d: Dav, url: string, depth: 0 | 1, props: string) => call(d, "PROPFIND", url, {
  headers: { ...XML, depth: String(depth) },
  body: `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="${CALDAV}" xmlns:cs="${CS}" xmlns:a="${APPLE}"><d:prop>${props}</d:prop></d:propfind>`,
}).then(parse);

/**
 * An href from the server, made absolute against the address it came from. It must stay on that origin: the
 * credentials go with every request, so a server cannot send them elsewhere through an href.
 */
export function resolveHref(href: string, base: string): string {
  const u = new URL(href, base);
  if (u.origin !== new URL(base).origin) throw new CalDavError("invalid_data", "the server pointed to another host");
  u.hash = "";
  return u.toString();
}

const hrefIn = (el: El | undefined, name: string) => textOf(first(first(el, name), `{${DAV}}href`));

/** Where the user's calendars live: the address, its principal, the principal's calendar home (RFC 6764 6). */
export async function discover(d: Dav, raw: string): Promise<{ homeUrl: string; calendars: RemoteCalendar[] }> {
  const start = normalizeDavUrl(raw);
  const principalOf = async (url: string) => {
    const r = await call(d, "PROPFIND", url, {
      headers: { ...XML, depth: "0" },
      body: `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="${CALDAV}"><d:prop><d:current-user-principal/><c:calendar-home-set/><d:resourcetype/></d:prop></d:propfind>`,
    });
    if (r.status !== 207) return null;
    const res = parse(r)[0];
    const base = r.url;
    const home = hrefIn(res?.props, `{${CALDAV}}calendar-home-set`);
    if (home) return { home: resolveHref(home, base) };
    const p = hrefIn(res?.props, `{${DAV}}current-user-principal`);
    return p ? { principal: resolveHref(p, base) } : null;
  };
  let found = await principalOf(start).catch((e) => { if (e instanceof CalDavError && e.code !== "auth") return null; throw e; });
  if (!found) {
    const wk = new URL("/.well-known/caldav", start).toString();
    found = await principalOf(wk);
  }
  if (!found) throw new CalDavError("not_caldav", "no CalDAV account at this address");
  let homeUrl = "home" in found ? found.home! : null;
  if (!homeUrl) {
    const r = await propfind(d, found.principal!, 0, "<c:calendar-home-set/>");
    const h = hrefIn(r[0]?.props, `{${CALDAV}}calendar-home-set`);
    if (!h) throw new CalDavError("not_caldav", "the account has no calendar home");
    homeUrl = resolveHref(h, found.principal!);
  }
  return { homeUrl, calendars: await listCalendars(d, homeUrl) };
}

/** Calendar collections in a home that hold events. */
export async function listCalendars(d: Dav, homeUrl: string): Promise<RemoteCalendar[]> {
  const rs = await propfind(d, homeUrl, 1,
    "<d:resourcetype/><d:displayname/><a:calendar-color/><cs:getctag/><c:supported-calendar-component-set/><d:current-user-privilege-set/>");
  const out: RemoteCalendar[] = [];
  for (const r of rs) {
    if (!r.props || !first(first(r.props, `{${DAV}}resourcetype`), `{${CALDAV}}calendar`)) continue;
    // a collection that says which components it takes must take events (tasks-only lists are left out)
    const comps = find(r.props, `{${CALDAV}}comp`).map((c) => (c.attrs.name ?? "").toUpperCase());
    if (comps.length && !comps.includes("VEVENT")) continue;
    const privs = first(r.props, `{${DAV}}current-user-privilege-set`);
    const canWrite = !privs || ["write", "write-content", "all", "bind"].some((p) => first(privs, `{${DAV}}${p}`));
    const url = resolveHref(r.href, homeUrl);
    const color = textOf(first(r.props, `{${APPLE}}calendar-color`)).slice(0, 7);
    out.push({
      url, name: textOf(first(r.props, `{${DAV}}displayname`)).slice(0, 200) || decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "CalDAV"),
      color: /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : null,
      ctag: textOf(first(r.props, `{${CS}}getctag`)) || null,
      readOnly: !canWrite,
    });
  }
  return out;
}

/** The collection's change tag; the same tag means nothing changed since (calendarserver ctag). */
export async function ctagOf(d: Dav, url: string): Promise<string | null> {
  const r = await propfind(d, url, 0, "<cs:getctag/><d:sync-token/>");
  const p = r[0]?.props;
  return textOf(first(p, `{${CS}}getctag`)) || textOf(first(p, `{${DAV}}sync-token`)) || null;
}

/** Every event object of a collection with its ETag. */
export async function listObjects(d: Dav, url: string): Promise<Map<string, string | null>> {
  const r = await call(d, "REPORT", url, {
    headers: { ...XML, depth: "1" },
    body: `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="${CALDAV}"><d:prop><d:getetag/></d:prop>`
      + `<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter></c:calendar-query>`,
  });
  const out = new Map<string, string | null>();
  for (const x of parse(r)) {
    const href = resolveHref(x.href, url);
    if (href === new URL(url).toString() || !x.ok) continue;
    out.set(href, textOf(first(x.props, `{${DAV}}getetag`)) || null);
  }
  return out;
}

/** The data of some objects, in batches. Objects the server no longer has are left out. */
export async function getObjects(d: Dav, url: string, hrefs: string[]): Promise<RemoteObject[]> {
  const out: RemoteObject[] = [];
  for (let i = 0; i < hrefs.length; i += MULTIGET_BATCH) {
    const part = hrefs.slice(i, i + MULTIGET_BATCH);
    const r = await call(d, "REPORT", url, {
      headers: { ...XML, depth: "1" },
      body: `<?xml version="1.0" encoding="utf-8"?><c:calendar-multiget xmlns:d="DAV:" xmlns:c="${CALDAV}"><d:prop><d:getetag/><c:calendar-data/></d:prop>`
        + part.map((h) => `<d:href>${xmlEscape(new URL(h).pathname + new URL(h).search)}</d:href>`).join("") + `</c:calendar-multiget>`,
    });
    for (const x of parse(r)) {
      const data = textOf(first(x.props, `{${CALDAV}}calendar-data`));
      if (!x.ok || !data) continue;
      out.push({ href: resolveHref(x.href, url), etag: textOf(first(x.props, `{${DAV}}getetag`)) || null, data });
    }
  }
  return out;
}

/** One object, after a write was refused because it changed meanwhile. Null when it is gone. */
export async function getObject(d: Dav, href: string): Promise<RemoteObject | null> {
  const r = await call(d, "GET", href, { headers: { accept: "text/calendar" } });
  if (r.status === 404 || r.status === 410) return null;
  if (r.status !== 200) throw new CalDavError("http", `the server answered ${r.status}`, r.status);
  return { href, etag: r.headers.etag ?? null, data: r.body };
}

/** Writes an object: If-Match its ETag, or If-None-Match * for a new one. Returns the new ETag when the server tells it. */
export async function putObject(d: Dav, href: string, ics: string, etag: string | null): Promise<string | null> {
  const r = await call(d, "PUT", href, {
    headers: { "content-type": "text/calendar; charset=utf-8", ...(etag ? { "if-match": etag } : { "if-none-match": "*" }) },
    body: ics,
  });
  if (r.status === 412) throw new CalDavError("precondition", "the event changed on the server", 412);
  if (r.status < 200 || r.status >= 300) throw new CalDavError("http", `the server answered ${r.status}`, r.status);
  return r.headers.etag ?? null;
}

export async function deleteObject(d: Dav, href: string, etag: string | null) {
  const r = await call(d, "DELETE", href, { headers: etag ? { "if-match": etag } : {} });
  if (r.status === 412) throw new CalDavError("precondition", "the event changed on the server", 412);
  if (r.status === 404 || r.status === 410) return;
  if (r.status < 200 || r.status >= 300) throw new CalDavError("http", `the server answered ${r.status}`, r.status);
}
