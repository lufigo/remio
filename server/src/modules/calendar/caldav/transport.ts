import { request } from "node:https";
import type { LookupFunction } from "node:net";
import { createGunzip, createInflate } from "node:zlib";
import { literalHostAllowed, safeLookup } from "../../../lib/push/unifiedpush.js";

/**
 * HTTP for the CalDAV client (D-093, D-100). The server is one the user names, so like a subscription it must be
 * https on a public address, checked after DNS and connected to exactly that address; every redirect is checked
 * the same way. Answers are capped while they stream.
 */
export type CalDavCode =
  | "invalid_url" | "not_public" | "auth" | "forbidden" | "not_found" | "precondition" | "http" | "too_large"
  | "timeout" | "network" | "not_caldav" | "invalid_data";

export class CalDavError extends Error {
  constructor(public code: CalDavCode, message: string = code, public status?: number) { super(message); }
}

export type DavRequest = { method: string; url: string; headers?: Record<string, string>; body?: string; maxBytes: number };
export type DavResponse = { status: number; headers: Record<string, string>; body: string; url: string };
/** One request with its redirects followed; tests put an in-memory server here. */
export type DavTransport = (r: DavRequest) => Promise<DavResponse>;

/** https only, no user name or password in it, a public host, at most 2048 characters; a bare host gets https://. */
export function normalizeDavUrl(raw: string): string {
  let s = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try { u = new URL(s); } catch { throw new CalDavError("invalid_url", "not an address"); }
  if (u.protocol !== "https:") throw new CalDavError("invalid_url", "the address must start with https");
  if (u.username || u.password) throw new CalDavError("invalid_url", "the address must not hold a user name or password");
  if (!u.hostname || u.hostname.endsWith(".")) throw new CalDavError("invalid_url", "no host");
  if (!literalHostAllowed(u.hostname)) throw new CalDavError("not_public", "the address is not public");
  u.hash = "";
  const out = u.toString();
  if (out.length > 2048) throw new CalDavError("invalid_url", "the address is too long");
  return out;
}

const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;

function once(url: URL, r: DavRequest, lookup: LookupFunction, deadline: number) {
  return new Promise<{ status: number; headers: Record<string, string>; body: string }>((resolve, reject) => {
    const left = deadline - Date.now();
    if (left <= 0) return reject(new CalDavError("timeout"));
    const headers = { "user-agent": "remio (CalDAV)", "accept-encoding": "gzip, deflate", ...r.headers };
    const req = request(url, { method: r.method, headers, lookup, timeout: left }, (res) => {
      const status = res.statusCode ?? 0;
      const hs: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") hs[k] = v;
      const declared = Number(res.headers["content-length"]);
      if (declared > r.maxBytes) { res.destroy(); return reject(new CalDavError("too_large")); }
      const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
      const stream = enc === "gzip" ? res.pipe(createGunzip()) : enc === "deflate" ? res.pipe(createInflate()) : res;
      const parts: Buffer[] = [];
      let size = 0;
      stream.on("data", (b: Buffer) => {
        size += b.length;
        if (size > r.maxBytes) { res.destroy(); stream.destroy(); reject(new CalDavError("too_large")); return; }
        parts.push(b);
      });
      stream.on("end", () => resolve({ status, headers: hs, body: Buffer.concat(parts).toString("utf8") }));
      stream.on("error", () => reject(new CalDavError("network", "broken response")));
    });
    req.on("timeout", () => req.destroy(new CalDavError("timeout")));
    req.on("error", (e: any) => reject(e instanceof CalDavError ? e
      : e?.code === "ENOTPUBLIC" ? new CalDavError("not_public", "the address is not public")
      : new CalDavError("network", e?.code ?? "network error")));
    req.end(r.body);
  });
}

/**
 * The real transport. A redirect keeps the method, body and credentials (the well-known address of iCloud and
 * others leads to another host of the same provider), but only to another public https address.
 */
export function httpsDavTransport(o: { lookup?: LookupFunction } = {}): DavTransport {
  const lookup = o.lookup ?? safeLookup([]);
  return async (r) => {
    let url = new URL(normalizeDavUrl(r.url));
    const deadline = Date.now() + TIMEOUT_MS;
    for (let hop = 0; ; hop++) {
      const res = await once(url, r, lookup, deadline);
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
        if (hop >= MAX_REDIRECTS) throw new CalDavError("http", "too many redirects", res.status);
        url = new URL(normalizeDavUrl(new URL(res.headers.location, url).toString()));
        continue;
      }
      return { ...res, url: url.toString() };
    }
  };
}
