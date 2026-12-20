/** Writing WebDAV multistatus answers (RFC 4918, 4791, 6578) for the CalDAV server (D-105). */
export const DAV = "DAV:";
export const CALDAV = "urn:ietf:params:xml:ns:caldav";
export const CS = "http://calendarserver.org/ns/";
export const ICAL = "http://apple.com/ns/ical/";
const PREFIX: Record<string, string> = { [DAV]: "d", [CALDAV]: "c", [CS]: "cs", [ICAL]: "ical" };

// characters XML 1.0 forbids even as references: one in a name or a title would make the whole answer unreadable
// for every member's app, so they are dropped
export const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `{namespace}local` → [namespace, local]. */
export function split(key: string): [string, string] {
  const m = /^\{([^}]*)\}(.+)$/.exec(key);
  return m ? [m[1]!, m[2]!] : ["", key];
}

/** An element for a property name; a namespace we do not know gets its own declaration. */
export function el(key: string, inner = ""): string {
  const [ns, local] = split(key);
  if (!/^[A-Za-z_][\w.-]*$/.test(local)) return "";
  const p = PREFIX[ns];
  const open = p ? `${p}:${local}` : `x:${local} xmlns:x="${esc(ns)}"`;
  const close = p ? `${p}:${local}` : `x:${local}`;
  return inner ? `<${open}>${inner}</${close}>` : `<${open}/>`;
}

export const href = (h: string) => `<d:href>${esc(h)}</d:href>`;

/** One `response`: properties found (key → inner XML) and the ones that are not there. */
export function response(h: string, found: [string, string][], missing: string[] = []): string {
  let out = `<d:response>${href(h)}`;
  if (found.length) out += `<d:propstat><d:prop>${found.map(([k, v]) => el(k, v)).join("")}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>`;
  if (missing.length) out += `<d:propstat><d:prop>${missing.map((k) => el(k)).join("")}</d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>`;
  if (!found.length && !missing.length) out += `<d:propstat><d:prop/><d:status>HTTP/1.1 200 OK</d:status></d:propstat>`;
  return out + "</d:response>";
}

/** A `response` with only a status (an object that is gone, in a sync report or a multiget). */
export const statusResponse = (h: string, status: string) => `<d:response>${href(h)}<d:status>HTTP/1.1 ${status}</d:status></d:response>`;

export function multistatus(responses: string[], extra = ""): string {
  return `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:" xmlns:c="${CALDAV}" xmlns:cs="${CS}" xmlns:ical="${ICAL}">`
    + responses.join("") + extra + "</d:multistatus>";
}

/** An error body with a precondition (RFC 4918 16, RFC 4791 5.3.2.1). */
export const davError = (key: string, inner = "") =>
  `<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:" xmlns:c="${CALDAV}">${el(key, inner)}</d:error>`;
