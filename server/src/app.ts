import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { existsSync } from "node:fs";
import Fastify from "fastify";
import type { Pool } from "pg";
import { ZodError } from "zod";
import type { Config } from "./config.js";
import { createDb } from "./db/index.js";
import { ApiError } from "./lib/errors.js";
import type { Oidc } from "./lib/oidc.js";
import { noMail, type Mailer } from "./lib/mail.js";
import { Cleanup } from "./jobs/cleanup.js";
import { startJobs } from "./jobs/scheduler.js";
import { configureImip, imipApiRoutes, imipRoutes, sendImipDue } from "./modules/calendar/imip.js";
import { availabilityRoutes } from "./modules/calendar/availability.js";
import { bookingRoutes, configureBookings, sendBookingMailsDue } from "./modules/calendar/bookings.js";
import { bookingPageRoutes } from "./modules/calendar/booking-page.js";
import type { Pusher } from "./lib/push/index.js";
import { eventRoutes } from "./modules/sync/events.js";
import { Notifier } from "./modules/sync/notifier.js";
import { authenticate } from "./plugins/auth.js";
import { authRoutes } from "./modules/auth/routes.js";
import { exportRoutes } from "./modules/export/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { attachmentRoutes } from "./modules/attachments/routes.js";
import { listRoutes } from "./modules/lists/routes.js";
import { attendeeRoutes } from "./modules/calendar/attendees.js";
import { calendarRoutes } from "./modules/calendar/routes.js";
import { feedRoutes } from "./modules/calendar/feeds.js";
import { importRoutes } from "./modules/calendar/import.js";
import { httpsFeedFetcher, type FeedFetcher } from "./modules/calendar/fetch.js";
import { refreshDue, subscriptionRoutes } from "./modules/calendar/subscriptions.js";
import { caldavRoutes } from "./modules/calendar/caldav/routes.js";
import { syncDue } from "./modules/calendar/caldav/sync.js";
import { httpsDavTransport, type DavTransport } from "./modules/calendar/caldav/transport.js";
import { holidayRoutes, refreshHolidays } from "./modules/calendar/holidays.js";
import { loadKey, secretBox } from "./lib/secretbox.js";
import { sendCalendarNotices } from "./modules/calendar/notices.js";
import { searchRoutes } from "./modules/search/routes.js";
import { meRoutes } from "./modules/me/routes.js";
import { noteFileRoutes } from "./modules/notes/files.js";
import { noteMarkdownRoutes } from "./modules/notes/markdown-io.js";
import { noteRoutes } from "./modules/notes/routes.js";
import { noteCommentRoutes } from "./modules/notes/comments.js";
import { noteDuplicateRoutes } from "./modules/notes/duplicate.js";
import { noteTemplateRoutes } from "./modules/notes/templates.js";
import { noteHistoryRoutes } from "./modules/notes/history.js";
import { noteRefRoutes } from "./modules/notes/refs.js";
import { notePropertyRoutes } from "./modules/notes/props.js";
import { noteLinkRoutes } from "./modules/notes/links.js";
import { liveAccess, noteSocketRoutes } from "./modules/notes/ws.js";
import { noteSharingRoutes } from "./modules/notes/sharing.js";
import { syncRoutes } from "./modules/sync/routes.js";
import { appPasswordRoutes } from "./modules/dav/auth.js";
import { davRoutes } from "./modules/dav/routes.js";

/** The path without query string, and without the token of a public link. */
export const logUrl = (u: string) => u.split("?")[0]!.replace(/(\/p\/|\/public\/notes\/|\/ics\/|\/app-passwords\/profile\/)[\w-]+/, "$1:token")
  .replace(/^\/i\/[\w.-]+/, "/i/:token") // a guest's link to answer an invitation (D-107)
  .replace(/^\/b\/[\w-]+/, "/b/:code").replace(/^\/bm\/[\w.-]+/, "/bm/:token"); // booking pages and a guest's booking (D-108)

export type Deps = {
  pool: Pick<Pool, "query"> & Partial<Pool>; config: Config; oidc: Oidc | null; mailer?: Mailer; pusher?: Pusher; quiet?: boolean; jobs?: boolean;
  feedFetcher?: FeedFetcher; // downloads subscribed calendars; tests pass their own
  davTransport?: DavTransport; // talks to CalDAV servers; tests pass an in-memory one
};

export async function buildApp({ pool, config, oidc, mailer = noMail, pusher, quiet, jobs, feedFetcher, davTransport }: Deps) {
  const app = Fastify({
    logger: quiet ? false : {
      redact: ["req.headers.authorization", "req.headers.cookie"],
      // drop query strings: OIDC code/state must never reach the logs
      // and public link tokens: they are the whole secret of a link, so only a hash is kept in the database and none may sit in a log
      serializers: { req: (r) => ({ method: r.method, url: logUrl(r.url), remoteAddress: r.ip }) },
    },
    bodyLimit: 1024 * 1024, // JSON 1 MB, see SERVER.md
    // addresses work as well (Fastify ignores a hop count and trusts nobody); the cast keeps Fastify on its HTTP/1 overload
    trustProxy: config.TRUST_PROXY as boolean,
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof ApiError) return reply.code(err.status).send({ code: err.code, message: err.message });
    if (err instanceof ZodError) return reply.code(400).send({ code: "validation", message: "Invalid request" });
    if (err.statusCode === 429) return reply.code(429).send({ code: "rate_limited", message: "Too many requests" });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ code: "bad_request", message: "Bad request" });
    req.log.error(err);
    return reply.code(500).send({ code: "internal", message: "Internal error" });
  });

  await app.register(rateLimit, { global: false });
  await app.register(websocket, { options: { maxPayload: 1024 * 1024 } });

  // CSP for pages (not the API): our own scripts and styles only, no inline code, no framing.
  // 'wasm-unsafe-eval' lets the calendar compile cal-core (D-098) from our own .wasm; it allows no eval of JavaScript.
  const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src https:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
  app.addHook("onSend", (req, reply, _payload, done) => {
    reply.header("x-content-type-options", "nosniff").header("referrer-policy", "no-referrer");
    // a page that sets its own, stricter policy keeps it (the guest page of D-107 has inline styles and nothing else)
    if (!req.url.startsWith("/api") && req.url !== "/health") {
      if (!reply.hasHeader("content-security-policy")) reply.header("content-security-policy", CSP);
      reply.header("x-frame-options", "DENY");
    }
    done();
  });

  const health = async (_req: unknown, reply: any) => {
    try {
      await pool.query("select 1");
      return { status: "ok" };
    } catch {
      return reply.code(503).send({ status: "db_unavailable" });
    }
  };
  app.get("/health", health);

  const db = createDb(pool as Pool);
  const auth = authenticate(db, config.TOKEN_SIGNING_KEY);
  const notifier = new Notifier(db, pusher, { minPushGapMs: config.PUSH_MIN_GAP_MS, log: app.log });
  app.addHook("onClose", async () => notifier.close());
  const cleanup = new Cleanup(db, config.DATA_DIR);
  configureImip(mailer, config.TOKEN_SIGNING_KEY, config.PUBLIC_URL, config.SMTP_FROM);
  configureBookings(config.TOKEN_SIGNING_KEY);
  const calKey = loadKey({ keyFile: config.CALENDAR_KEY_FILE, dataDir: config.DATA_DIR });
  const subs = { fetcher: feedFetcher ?? httpsFeedFetcher(), box: secretBox(calKey), key: calKey };
  const dav = { transport: davTransport ?? httpsDavTransport(), box: subs.box };
  if (jobs) {
    const stop = startJobs([
      { name: "cleanup", everyMs: 6 * 3600_000, run: async () => { await cleanup.run(); } }, // idempotent, cheap when nothing is due
      ...(pusher ? [{ name: "push-credentials", everyMs: 24 * 3600_000, run: () => pusher.check() }] : []),
      { name: "calendar-notices", everyMs: 30_000, run: async () => { await sendCalendarNotices(db, notifier); } },
      { name: "calendar-subscriptions", everyMs: 60_000, run: async () => { await refreshDue(db, subs, notifier); } },
      { name: "calendar-caldav", everyMs: 30_000, run: async () => { await syncDue(db, dav, notifier); } },
      { name: "calendar-imip", everyMs: 30_000, run: async () => { await sendImipDue(db, app.log); } },
      { name: "calendar-bookings", everyMs: 15_000, run: async () => { await sendBookingMailsDue(db, app.log); } },
      { name: "calendar-holidays", everyMs: 24 * 3600_000, run: async () => { await refreshHolidays(db, notifier); } },
      ...(pusher?.sweep ? [{ name: "relay-sweep", everyMs: 6 * 3600_000, run: async () => { await pusher.sweep!(); } }] : []),
    ], app.log);
    app.addHook("onClose", async () => stop());
  }
  await app.register(async (v1) => {
    v1.get("/health", health);
    authRoutes(v1, { db, config, oidc, mailer, notifier, authenticate: auth });
    const live = liveAccess();
    meRoutes(v1, { db, notifier, authenticate: auth, dataDir: config.DATA_DIR, live });
    syncRoutes(v1, { db, config, notifier, authenticate: auth });
    eventRoutes(v1, { notifier, authenticate: auth });
    noteRoutes(v1, { db, notifier, authenticate: auth, live });
    noteSharingRoutes(v1, { db, notifier, authenticate: auth, live });
    noteSocketRoutes(v1, { db, config, notifier, authenticate: auth, live });
    listRoutes(v1, { db, notifier, authenticate: auth });
    calendarRoutes(v1, { db, notifier, authenticate: auth });
    attendeeRoutes(v1, { db, authenticate: auth });
    imipApiRoutes(v1, { db, authenticate: auth });
    availabilityRoutes(v1, { db, authenticate: auth });
    bookingRoutes(v1, { db, notifier, authenticate: auth });
    feedRoutes(v1, { db, config, authenticate: auth });
    importRoutes(v1, { db, notifier, authenticate: auth });
    holidayRoutes(v1, { db, notifier, authenticate: auth });
    subscriptionRoutes(v1, { db, notifier, authenticate: auth, subs, rateMax: config.SUBSCRIBE_RATE_LIMIT_MAX });
    caldavRoutes(v1, { db, notifier, authenticate: auth, deps: dav, rateMax: config.SUBSCRIBE_RATE_LIMIT_MAX });
    searchRoutes(v1, { db, authenticate: auth });
    appPasswordRoutes(v1, { db, config, authenticate: auth });
    adminRoutes(v1, { db, config, oidc, mailer, pusher, notifier, cleanup, authenticate: auth });
    exportRoutes(v1, { db, config, authenticate: auth });
    attachmentRoutes(v1, { db, config, notifier, authenticate: auth });
    noteFileRoutes(v1, { db, config, authenticate: auth });
    noteCommentRoutes(v1, { db, notifier, authenticate: auth });
    noteTemplateRoutes(v1, { db, config, notifier, authenticate: auth });
    noteDuplicateRoutes(v1, { db, config, notifier, authenticate: auth });
    noteHistoryRoutes(v1, { db, authenticate: auth, live });
    noteRefRoutes(v1, { db, authenticate: auth });
    notePropertyRoutes(v1, { db, notifier, authenticate: auth, live });
    noteMarkdownRoutes(v1, { db, config, notifier, authenticate: auth, live }); // after attachmentRoutes: shares its octet-stream parser
    noteLinkRoutes(v1, { db, config, authenticate: auth }); // after attachmentRoutes: shares its octet-stream parser
  }, { prefix: "/api/v1" });
  // the guest's answer to an invitation by e-mail (D-107), a public page outside the API
  imipRoutes(app, { db, notifier });
  // booking pages for guests and their own bookings (D-108), public pages outside the API as well
  bookingPageRoutes(app, { db, notifier, rateMax: config.BOOKING_RATE_LIMIT_MAX });
  // the CalDAV server (D-105): its own paths, Basic auth with app passwords, WebDAV methods
  await davRoutes(app, { db, config, notifier });

  if (existsSync(config.WEB_DIR)) {
    await app.register(fastifyStatic, { root: config.WEB_DIR, redirect: true, cacheControl: true, maxAge: "5m" });
    // the public page of a note link lives at /p/<token>; the web app takes over from the index (not for search engines, no referrer)
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && /^\/p\/[\w-]{1,100}\/?$/.test(req.url.split("?")[0]!)) {
        return reply.header("referrer-policy", "no-referrer").header("x-robots-tag", "noindex, nofollow").header("cache-control", "no-store").sendFile("index.html");
      }
      return reply.code(404).send({ message: `Route ${req.method}:${req.url} not found`, error: "Not Found", statusCode: 404 });
    });
  } else app.log.warn({ dir: config.WEB_DIR }, "web directory not found, static files are not served");

  return app;
}
