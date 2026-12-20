import { request } from "node:https";
import type { LookupFunction } from "node:net";
import { createGunzip, createInflate } from "node:zlib";
import { literalHostAllowed, safeLookup } from "../../lib/push/unifiedpush.js";

/**
 * Downloading a subscribed calendar (D-093). The address comes from a user, so like a UnifiedPush endpoint (D-086)
 * it must be https on a public address, checked after DNS with the connection going to exactly that address; a
 * redirect is checked the same way. The body is capped while it streams, compressed or not.
 */

export class FeedError extends Error {
  constructor(public code: "invalid_url" | "not_public" | "http" | "too_large" | "timeout" | "network" | "not_ics", message: string = code, public status?: number) {
    super(message);
  }
}

/** webcal:// is https://; nothing but https, no user name or password in the address, at most 2048 characters. */
export function normalizeFeedUrl(raw: string): string {
  let s = raw.trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:/i, "https:");
  let u: URL;
  try { u = new URL(s); } catch { throw new FeedError("invalid_url", "not an address"); }
  if (u.protocol !== "https:") throw new FeedError("invalid_url", "the address must start with https or webcal");
  if (u.username || u.password) throw new FeedError("invalid_url", "the address must not hold a user name or password");
  if (!u.hostname || u.hostname.endsWith(".")) throw new FeedError("invalid_url", "no host");
  // an address written as numbers skips the DNS check of the connection, so it is checked here
  if (!literalHostAllowed(u.hostname)) throw new FeedError("not_public", "the address is not public");
  u.hash = "";
  const out = u.toString();
  if (out.length > 2048) throw new FeedError("invalid_url", "the address is too long");
  return out;
}

export type FeedResponse =
  | { status: "unchanged" }
  | { status: "ok"; body: string; etag: string | null; lastModified: string | null };
export type FeedFetcher = (url: string, o: { etag?: string | null; lastModified?: string | null; maxBytes: number }) => Promise<FeedResponse>;

const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

function once(url: URL, headers: Record<string, string>, maxBytes: number, lookup: LookupFunction, deadline: number) {
  return new Promise<{ status: number; location?: string; body?: Buffer; etag?: string; lastModified?: string }>((resolve, reject) => {
    const left = deadline - Date.now();
    if (left <= 0) return reject(new FeedError("timeout"));
    const req = request(url, { method: "GET", headers, lookup, timeout: left }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, location: res.headers.location }); }
      if (status !== 200) { res.resume(); return resolve({ status }); }
      const declared = Number(res.headers["content-length"]);
      if (declared > maxBytes) { res.destroy(); return reject(new FeedError("too_large")); }
      const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
      const stream = enc === "gzip" ? res.pipe(createGunzip()) : enc === "deflate" ? res.pipe(createInflate()) : res;
      const parts: Buffer[] = [];
      let size = 0;
      stream.on("data", (b: Buffer) => {
        size += b.length;
        if (size > maxBytes) { res.destroy(); stream.destroy(); reject(new FeedError("too_large")); return; }
        parts.push(b);
      });
      stream.on("end", () => resolve({
        status, body: Buffer.concat(parts), etag: res.headers.etag ?? undefined,
        lastModified: (res.headers["last-modified"] as string | undefined) ?? undefined,
      }));
      stream.on("error", () => reject(new FeedError("network", "broken response")));
    });
    req.on("timeout", () => req.destroy(new FeedError("timeout")));
    req.on("error", (e: any) => reject(e instanceof FeedError ? e
      : e?.code === "ENOTPUBLIC" ? new FeedError("not_public", "the address is not public")
      : new FeedError("network", e?.code ?? "network error")));
    req.end();
  });
}

/** The real fetcher: conditional GET, redirects followed only to https and only after the same address check. */
export function httpsFeedFetcher(o: { lookup?: LookupFunction } = {}): FeedFetcher {
  const lookup = o.lookup ?? safeLookup([]);
  return async (raw, opt) => {
    let url = new URL(normalizeFeedUrl(raw));
    const deadline = Date.now() + TIMEOUT_MS;
    const headers: Record<string, string> = {
      "user-agent": "remio (calendar subscription)", accept: "text/calendar, */*;q=0.5", "accept-encoding": "gzip, deflate",
    };
    if (opt.etag) headers["if-none-match"] = opt.etag;
    if (opt.lastModified) headers["if-modified-since"] = opt.lastModified;
    for (let hop = 0; ; hop++) {
      const r = await once(url, headers, opt.maxBytes, lookup, deadline);
      if (r.status === 304) return { status: "unchanged" };
      if (r.status >= 300 && r.status < 400 && r.location) {
        if (hop >= MAX_REDIRECTS) throw new FeedError("http", "too many redirects", r.status);
        url = new URL(normalizeFeedUrl(new URL(r.location, url).toString()));
        continue;
      }
      if (r.status !== 200 || !r.body) throw new FeedError("http", `the server answered ${r.status}`, r.status);
      const body = r.body.toString("utf8");
      if (!/BEGIN:VCALENDAR/i.test(body.slice(0, 4096))) throw new FeedError("not_ics", "the address does not return a calendar");
      return { status: "ok", body, etag: r.etag ?? null, lastModified: r.lastModified ?? null };
    }
  };
}
