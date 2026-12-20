import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { events, tasks } from "../../db/schema.js";
import { parseXml, type El, XmlError } from "../calendar/caldav/xml.js";
import { calendarSettings } from "../calendar/settings.js";
import { PushRejected, type Ctx, type Effects } from "../sync/engine.js";
import type { Notifier } from "../sync/notifier.js";
import { davUser, throttled, type DavAuth } from "./auth.js";
import { deleteEvent, eventBodies, eventBody, eventEtag, putEvent, uidAt, type Cond } from "./events.js";
import { deleteTask, putTask, taskAt, taskBodies, taskEtag } from "./tasks.js";
import {
  collection, collections, collectionSeq, davColor, DavError, listObjects, parseToken, syncToken, writableEvents,
  type Coll, type Obj,
} from "./store.js";
import { CALDAV, CS, DAV, davError, esc, href, ICAL, multistatus, response, statusResponse } from "./xml.js";

/**
 * remio as a CalDAV server (D-105, RFC 4791 with sync-collection from RFC 6578). Calendar apps sign in with an app
 * password; everything else of the account stays behind its tokens. Layout:
 *   /dav/                              root, points at the principal
 *   /dav/principals/<user>/            the account
 *   /dav/calendars/<user>/             calendar home: calendars and lists
 *   /dav/calendars/<user>/<id>/        a calendar (VEVENT) or a list (VTODO)
 *   /dav/calendars/<user>/<id>/<name>  one object
 */
const MAX_BODY = 2 * 1024 * 1024;
const MAX_PROPS = 100; // Apple asks for about 30 at once
const MAX_HREFS = 1000; // a multiget per request; apps send them in batches
const METHODS = ["GET", "HEAD", "PUT", "DELETE", "OPTIONS", "POST", "PROPFIND", "PROPPATCH", "REPORT", "MKCALENDAR", "MKCOL"] as const;
const DAV_HEADER = "1, 3, calendar-access";
const ALLOW = "OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, REPORT";

type Res =
  | { kind: "root" } | { kind: "principal" } | { kind: "home" }
  | { kind: "coll"; c: Coll } | { kind: "obj"; c: Coll; name: string };

const k = (ns: string, local: string) => `{${ns}}${local}`;
const child = (e: El | undefined, name: string) => e?.children.find((x) => x.name === name);
const children = (e: El | undefined, name: string) => e?.children.filter((x) => x.name === name) ?? [];

export async function davRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier }) {
  const { db } = o;
  for (const m of ["PROPFIND", "PROPPATCH", "REPORT", "MKCALENDAR", "MKCOL"]) {
    if (!app.supportedMethods.includes(m)) app.addHttpMethod(m, { hasBody: true });
  }

  await app.register(async (dav) => {
    dav.removeAllContentTypeParsers();
    dav.addContentTypeParser("*", { parseAs: "string", bodyLimit: MAX_BODY }, (_req, body, done) => done(null, body));
    const route = { config: { rateLimit: { max: 1200, timeWindow: "1 minute" } } };
    dav.route({ method: [...METHODS], url: "/dav", ...route, handler: (req, reply) => handle(req, reply) });
    dav.route({ method: [...METHODS], url: "/dav/*", ...route, handler: (req, reply) => handle(req, reply) });
    // Apple asks the server root first (RFC 6764: current-user-principal on the context path)
    dav.route({ method: ["PROPFIND"], url: "/", ...route, handler: (req, reply) => handle(req, reply) });
    dav.route({
      method: [...METHODS], url: "/.well-known/caldav", ...route,
      handler: (_req, reply) => reply.code(301).header("location", "/dav/").send(),
    });
  });

  const principalHref = (a: DavAuth) => `/dav/principals/${a.userId}/`;
  const homeHref = (a: DavAuth) => `/dav/calendars/${a.userId}/`;
  const collHref = (a: DavAuth, c: Coll) => `${homeHref(a)}${c.id}/`;
  const objHref = (a: DavAuth, c: Coll, name: string) => `${collHref(a, c)}${encodeURIComponent(name)}`;
  const hrefOf = (a: DavAuth, r: Res) =>
    r.kind === "root" ? "/dav/" : r.kind === "principal" ? principalHref(a) : r.kind === "home" ? homeHref(a)
      : r.kind === "coll" ? collHref(a, r.c) : objHref(a, r.c, r.name);

  async function handle(req: FastifyRequest, reply: FastifyReply) {
    reply.header("dav", DAV_HEADER);
    if (req.method === "OPTIONS") return reply.code(200).header("allow", ALLOW).send();
    if (!(await calendarSettings(db)).caldavServer) return reply.code(404).send();
    if (throttled(req.ip)) return reply.code(429).send();
    const a = await davUser(db, req.headers.authorization, req.ip);
    if (!a) return reply.code(401).header("www-authenticate", 'Basic realm="remio", charset="UTF-8"').send();
    // remio's calendars and lists are made in the apps, not by a calendar app
    if (req.method === "MKCALENDAR" || req.method === "MKCOL") {
      return reply.code(403).type("application/xml; charset=utf-8").send(davError("{DAV:}need-privileges"));
    }
    try {
      const res = await resolve(a, req.url);
      if (!res) return reply.code(404).send();
      switch (req.method) {
        case "PROPFIND": return await propfind(req, reply, a, res);
        case "REPORT": return await report(req, reply, a, res);
        case "GET": case "HEAD": return await get(req, reply, a, res);
        case "PUT": return await put(req, reply, a, res);
        case "DELETE": return await del(req, reply, a, res);
        case "PROPPATCH": return await proppatch(req, reply, a, res);
        default: return reply.code(405).header("allow", ALLOW).send();
      }
    } catch (e) {
      if (e instanceof DavError) {
        reply.code(e.status).headers(e.headers);
        return e.body ? reply.type("application/xml; charset=utf-8").send(e.body) : reply.send();
      }
      if (e instanceof XmlError) return reply.code(400).send();
      if (e instanceof PushRejected) {
        req.log.info({ code: e.code }, "caldav write refused");
        if (e.code === "validation" || e.code === "immutable_field") {
          return reply.code(400).type("application/xml; charset=utf-8").send(davError(`{${CALDAV}}valid-calendar-object-resource`));
        }
        if (e.code === "conflict") return reply.code(409).send();
        return reply.code(403).type("application/xml; charset=utf-8").send(davError("{DAV:}need-privileges"));
      }
      throw e;
    }
  }

  async function resolve(a: DavAuth, url: string): Promise<Res | null> {
    let segs: string[];
    try { segs = new URL(url, "http://x").pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { throw new DavError(400); }
    if (!segs.length) return { kind: "root" };
    if (segs[0] !== "dav") return null;
    if (segs.length === 1) return { kind: "root" };
    // another account's principal or home is not there for this app password
    if (segs[2] !== undefined && segs[2] !== a.userId) return null;
    if (segs[1] === "principals" && segs.length === 3) return { kind: "principal" };
    if (segs[1] !== "calendars" || segs.length < 3 || segs.length > 5) return null;
    if (segs.length === 3) return { kind: "home" };
    if (!/^[0-9a-f-]{36}$/i.test(segs[3]!)) return null;
    const c = await collection(db, a.userId, segs[3]!.toLowerCase());
    if (!c) return null;
    if (segs.length === 4) return { kind: "coll", c };
    // a name is kept in dav_names and echoed in every listing: short and printable
    if (segs[4]!.length > 255 || /[\u0000-\u001F\u007F]/.test(segs[4]!)) throw new DavError(400);
    return { kind: "obj", c, name: segs[4]! };
  }

  // ---------- properties ----------
  const PRIV_READ = "<d:privilege><d:read/></d:privilege><d:privilege><d:read-current-user-privilege-set/></d:privilege>";
  const PRIV_WRITE = "<d:privilege><d:write/></d:privilege><d:privilege><d:write-content/></d:privilege><d:privilege><d:bind/></d:privilege><d:privilege><d:unbind/></d:privilege><d:privilege><d:write-properties/></d:privilege>";
  const canWrite = (c: Coll) => c.type === "tasks" || writableEvents(c);
  const ALLPROP = [k(DAV, "resourcetype"), k(DAV, "displayname"), k(DAV, "getetag"), k(DAV, "getcontenttype"), k(CS, "getctag")];

  type Extra = { obj?: Obj; data?: string | null; order?: number };
  async function propsOf(a: DavAuth, r: Res, keys: string[], x: Extra = {}, all = false): Promise<[[string, string][], string[]]> {
    const found: [string, string][] = [], missing: string[] = [];
    for (const key of keys) {
      const v = await prop(a, r, key, x);
      if (v === null) { if (!all) missing.push(key); } else found.push([key, v]);
    }
    return [found, missing];
  }

  async function prop(a: DavAuth, r: Res, key: string, x: Extra): Promise<string | null> {
    switch (key) {
      case k(DAV, "current-user-principal"): return href(principalHref(a));
      case k(DAV, "principal-URL"): return r.kind === "principal" ? href(principalHref(a)) : null;
      case k(CALDAV, "calendar-home-set"): return r.kind === "principal" || r.kind === "root" ? href(homeHref(a)) : null;
      case k(CALDAV, "calendar-user-address-set"):
        return r.kind === "principal" ? (a.email ? href(`mailto:${a.email}`) : "") + href(principalHref(a)) : null;
      case k(DAV, "resourcetype"):
        return r.kind === "principal" ? "<d:principal/>" : r.kind === "coll" ? "<d:collection/><c:calendar/>" : r.kind === "obj" ? "" : "<d:collection/>";
      case k(DAV, "displayname"):
        return r.kind === "coll" ? esc(r.c.name) : r.kind === "principal" || r.kind === "home" ? esc(a.name) : null;
      case k(DAV, "current-user-privilege-set"):
        return `${r.kind === "coll" || r.kind === "obj" ? (canWrite(r.c) ? PRIV_WRITE : "") : ""}${PRIV_READ}`;
      case k(DAV, "owner"): return r.kind === "home" ? href(principalHref(a)) : null;
      case k(DAV, "supported-report-set"):
        if (r.kind !== "coll") return null;
        return ["c:calendar-multiget", "c:calendar-query", "d:sync-collection"]
          .map((n) => `<d:supported-report><d:report><${n}/></d:report></d:supported-report>`).join("");
      case k(CALDAV, "supported-calendar-component-set"):
        return r.kind === "coll" ? `<c:comp name="${r.c.type === "events" ? "VEVENT" : "VTODO"}"/>` : null;
      case k(CALDAV, "supported-calendar-data"):
        return r.kind === "coll" ? '<c:calendar-data content-type="text/calendar" version="2.0"/>' : null;
      case k(CALDAV, "max-resource-size"): return r.kind === "coll" ? String(MAX_BODY) : null;
      case k(CALDAV, "schedule-calendar-transp"): return r.kind === "coll" && r.c.type === "events" ? "<c:opaque/>" : null;
      case k(CS, "getctag"): return r.kind === "coll" ? esc(`"${await collectionSeq(db, r.c, a.userId)}"`) : null;
      case k(DAV, "sync-token"): return r.kind === "coll" ? esc(syncToken(await collectionSeq(db, r.c, a.userId))) : null;
      case k(ICAL, "calendar-color"): { const c = r.kind === "coll" ? davColor(r.c.color) : null; return c ? esc(c) : null; }
      case k(ICAL, "calendar-order"): return r.kind === "coll" && x.order !== undefined ? String(x.order) : null;
      case k(DAV, "getetag"): return r.kind === "obj" && x.obj ? esc(x.obj.etag) : null;
      case k(DAV, "getcontenttype"):
        return r.kind === "obj" ? `text/calendar; charset=utf-8; component=${r.c.type === "events" ? "vevent" : "vtodo"}` : null;
      case k(CALDAV, "calendar-data"): return r.kind === "obj" && x.data ? esc(x.data) : null;
      default: return null;
    }
  }

  /** Which properties a PROPFIND or REPORT asks for; null for allprop. */
  function wanted(root: El | undefined): string[] | null {
    const p = child(root, k(DAV, "prop"));
    if (!p) return null;
    // each property once, and not thousands: every one is evaluated for every resource in the answer
    const keys = [...new Set(p.children.map((x) => x.name))];
    if (keys.length > MAX_PROPS) throw new DavError(400);
    return keys;
  }

  const parseBody = (req: FastifyRequest) => {
    const body = typeof req.body === "string" ? req.body.trim() : "";
    return body ? parseXml(body).children[0] : undefined;
  };
  const xml = (reply: FastifyReply, body: string) => reply.code(207).type("application/xml; charset=utf-8").send(body);

  async function bodiesFor(a: DavAuth, c: Coll, objs: Obj[]): Promise<Map<string, string>> {
    if (!objs.length) return new Map();
    if (c.type === "events") {
      const m = await eventBodies(db, c, objs.map((x) => x.uid), a);
      return new Map(objs.map((x) => [x.name, m.get(x.uid)!]).filter(([, v]) => v) as [string, string][]);
    }
    const m = await taskBodies(db, c, objs.map((x) => x.taskId!), a);
    return new Map(objs.map((x) => [x.name, m.get(x.taskId!)!]).filter(([, v]) => v) as [string, string][]);
  }

  async function objectResponses(a: DavAuth, c: Coll, objs: Obj[], keys: string[] | null) {
    const ks = keys ?? ALLPROP;
    const data = ks.includes(k(CALDAV, "calendar-data")) ? await bodiesFor(a, c, objs) : new Map<string, string>();
    const out: string[] = [];
    for (const obj of objs) {
      const r: Res = { kind: "obj", c, name: obj.name };
      const [found, missing] = await propsOf(a, r, ks, { obj, data: data.get(obj.name) ?? null }, !keys);
      out.push(response(hrefOf(a, r), found, missing));
    }
    return out;
  }

  // ---------- methods ----------
  async function propfind(req: FastifyRequest, reply: FastifyReply, a: DavAuth, res: Res) {
    const root = parseBody(req);
    if (root && root.name !== k(DAV, "propfind")) throw new DavError(400);
    const keys = root && !child(root, k(DAV, "allprop")) ? wanted(root) ?? ALLPROP : null;
    const depth = String(req.headers.depth ?? "1").trim();
    const deep = depth !== "0";
    const all = await collections(db, a.userId);
    const order = (c: Coll) => all.findIndex((x) => x.id === c.id) + 1;
    const out: string[] = [];
    if (res.kind === "obj") {
      const obj = (await listObjects(db, res.c, a.userId)).find((x) => x.live && x.name === res.name);
      if (!obj) return reply.code(404).send();
      out.push(...(await objectResponses(a, res.c, [obj], keys)));
      return xml(reply, multistatus(out));
    }
    const [found, missing] = await propsOf(a, res, keys ?? ALLPROP, res.kind === "coll" ? { order: order(res.c) } : {}, !keys);
    out.push(response(hrefOf(a, res), found, missing));
    if (deep && res.kind === "home") {
      for (const c of all) {
        const r: Res = { kind: "coll", c };
        const [f, m] = await propsOf(a, r, keys ?? ALLPROP, { order: order(c) }, !keys);
        out.push(response(hrefOf(a, r), f, m));
      }
    }
    if (deep && res.kind === "coll") {
      const objs = (await listObjects(db, res.c, a.userId)).filter((x) => x.live);
      out.push(...(await objectResponses(a, res.c, objs, keys)));
    }
    return xml(reply, multistatus(out));
  }

  async function report(req: FastifyRequest, reply: FastifyReply, a: DavAuth, res: Res) {
    const root = parseBody(req);
    if (!root) throw new DavError(400);
    // principal searches of Apple and Thunderbird: nobody else is listed (D-105)
    if ([k(DAV, "expand-property"), k(DAV, "principal-property-search"), k(DAV, "principal-search-property-set")].includes(root.name)) {
      return xml(reply, multistatus([]));
    }
    if (res.kind !== "coll") throw new DavError(403, davError("{DAV:}supported-report"));
    const c = res.c;
    const keys = wanted(root);
    if (root.name === k(CALDAV, "calendar-multiget")) {
      const objs = (await listObjects(db, c, a.userId)).filter((x) => x.live);
      const base = hrefOf(a, res);
      const byName = new Map(objs.map((x) => [x.name, x]));
      const hit: Obj[] = [], gone: string[] = [];
      // each object once: repeated hrefs would repeat its whole body in the answer
      const hrefs = [...new Set(children(root, k(DAV, "href")).map((h) => h.text.trim()))];
      if (hrefs.length > MAX_HREFS) throw new DavError(400);
      const seen = new Set<string>();
      for (const path of hrefs) {
        let name: string | null = null;
        try {
          const p = new URL(path, "http://x").pathname;
          if (p.startsWith(base)) name = decodeURIComponent(p.slice(base.length));
        } catch { /* a broken href is simply not found */ }
        const obj = name !== null ? byName.get(name) : undefined;
        if (obj) { if (!seen.has(obj.name)) { seen.add(obj.name); hit.push(obj); } } else gone.push(path);
      }
      const out = await objectResponses(a, c, hit, keys);
      for (const g of gone) out.push(statusResponse(g, "404 Not Found"));
      return xml(reply, multistatus(out));
    }
    if (root.name === k(CALDAV, "calendar-query")) {
      const objs = await queryObjects(a, c, child(root, k(CALDAV, "filter")));
      return xml(reply, multistatus(await objectResponses(a, c, objs, keys)));
    }
    if (root.name === k(DAV, "sync-collection")) {
      const tokenText = child(root, k(DAV, "sync-token"))?.text.trim() ?? "";
      const now = await collectionSeq(db, c, a.userId);
      const objs = await listObjects(db, c, a.userId);
      let since = 0;
      if (tokenText) {
        const t = parseToken(tokenText);
        if (t === null) throw new DavError(403, davError("{DAV:}valid-sync-token"));
        since = t;
      }
      // a change of the membership (role, colour) or of the list's tags changes every object
      const everything = !tokenText || c.memberSeq > since || (c.type === "tasks" && objs.some((x) => x.live && Number(x.etag.slice(1, -1).split("-")[2]) > since));
      const changed = objs.filter((x) => everything ? x.live : x.seq > since);
      const out = await objectResponses(a, c, changed.filter((x) => x.live), keys);
      if (tokenText) for (const x of changed.filter((x) => !x.live)) out.push(statusResponse(hrefOf(a, { kind: "obj", c, name: x.name }), "404 Not Found"));
      return xml(reply, multistatus(out, `<d:sync-token>${esc(syncToken(now))}</d:sync-token>`));
    }
    throw new DavError(403, davError("{DAV:}supported-report"));
  }

  /** calendar-query: the component, a time range for events, and "not completed" for tasks; anything else is not narrowed. */
  async function queryObjects(a: DavAuth, c: Coll, filter: El | undefined): Promise<Obj[]> {
    const objs = (await listObjects(db, c, a.userId)).filter((x) => x.live);
    const cal = child(filter, k(CALDAV, "comp-filter"));
    const comp = child(cal, k(CALDAV, "comp-filter"));
    if (!comp) return objs;
    const name = (comp.attrs.name ?? "").toUpperCase();
    if (name !== (c.type === "events" ? "VEVENT" : "VTODO")) return [];
    if (c.type === "events") {
      const tr = child(comp, k(CALDAV, "time-range"));
      const at = (v?: string) => {
        const m = v && /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(v);
        return m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!)) : null;
      };
      const start = at(tr?.attrs.start), end = at(tr?.attrs.end);
      if (!start && !end) return objs;
      const rows = await db.selectDistinct({ uid: events.uid }).from(events).where(and(
        eq(events.calendarId, c.id), isNull(events.deletedAt),
        end ? lt(events.startUtc, end) : sql`true`,
        start ? or(isNull(events.endUtc), gt(events.endUtc, start)) : sql`true`,
      ));
      const uids = new Set(rows.map((r) => r.uid));
      return objs.filter((x) => uids.has(x.uid));
    }
    // tasks: open ones only, the way Apple and Thunderbird ask for them
    const pfs = children(comp, k(CALDAV, "prop-filter"));
    const openOnly = pfs.some((p) => (p.attrs.name ?? "").toUpperCase() === "COMPLETED" && child(p, k(CALDAV, "is-not-defined")))
      || pfs.some((p) => {
        const tm = child(p, k(CALDAV, "text-match"));
        return (p.attrs.name ?? "").toUpperCase() === "STATUS" && tm && tm.attrs["negate-condition"] === "yes" && tm.text.trim().toUpperCase() === "COMPLETED";
      });
    if (!openOnly) return objs;
    const open = new Set((await db.select({ id: tasks.id }).from(tasks)
      .where(and(eq(tasks.listId, c.id), isNull(tasks.deletedAt), isNull(tasks.completedAt)))).map((r) => r.id));
    return objs.filter((x) => open.has(x.taskId!));
  }

  async function get(req: FastifyRequest, reply: FastifyReply, a: DavAuth, res: Res) {
    if (res.kind !== "obj") return reply.code(405).header("allow", ALLOW).send();
    const c = res.c;
    let body: string | null = null, etag: string | null = null;
    if (c.type === "events") {
      const uid = await uidAt(db, c, res.name);
      if (uid) { etag = await eventEtag(db, c, uid, a.userId); body = etag ? await eventBody(db, c, uid, a) : null; }
    } else {
      const id = await taskAt(db, c, res.name);
      if (id) { etag = await taskEtag(db, c, id); body = etag ? (await taskBodies(db, c, [id], a)).get(id) ?? null : null; }
    }
    if (!body || !etag) return reply.code(404).send();
    if (req.headers["if-none-match"] && req.headers["if-none-match"].split(",").map((s) => s.trim()).includes(etag)) return reply.code(304).header("etag", etag).send();
    reply.code(200).header("etag", etag).type("text/calendar; charset=utf-8");
    return req.method === "HEAD" ? reply.send() : reply.send(body);
  }

  const condOf = (req: FastifyRequest): Cond => ({
    ifMatch: typeof req.headers["if-match"] === "string" ? req.headers["if-match"] : undefined,
    ifNoneMatch: typeof req.headers["if-none-match"] === "string" ? req.headers["if-none-match"] : undefined,
  });
  const ctxOf = (): Ctx & { effects: Effects } => ({ maxAttachmentBytes: o.config.MAX_ATTACHMENT_BYTES, effects: { lists: new Set(), calendars: new Set(), assigned: [] } });
  function notify(req: FastifyRequest, a: DavAuth, effects: Effects) {
    void o.notifier.afterWrite({ listIds: effects.lists, calendarIds: effects.calendars, users: [...effects.users ?? []], assigned: effects.assigned, origin: a.deviceId })
      .catch((e) => req.log.warn({ err: e.message }, "notify failed"));
    for (const u of new Set(effects.invited ?? [])) void o.notifier.calendarInvited(u).catch((e) => req.log.warn({ err: e.message }, "notify failed"));
  }

  async function put(req: FastifyRequest, reply: FastifyReply, a: DavAuth, res: Res) {
    if (res.kind !== "obj") return reply.code(405).header("allow", ALLOW).send();
    const body = typeof req.body === "string" ? req.body : "";
    if (!body.trim()) throw new DavError(400, davError(`{${CALDAV}}valid-calendar-data`));
    const ctx = ctxOf();
    const base = hrefOf(a, { kind: "coll", c: res.c });
    const r = res.c.type === "events"
      ? await putEvent(db, a, res.c, res.name, body, condOf(req), ctx, base)
      : await putTask(db, a, res.c, res.name, body, condOf(req), ctx, base);
    notify(req, a, ctx.effects);
    if (r.etag) reply.header("etag", r.etag);
    return reply.code(r.created ? 201 : 204).send();
  }

  async function del(req: FastifyRequest, reply: FastifyReply, a: DavAuth, res: Res) {
    if (res.kind !== "obj") return reply.code(403).type("application/xml; charset=utf-8").send(davError("{DAV:}need-privileges"));
    const ctx = ctxOf();
    if (res.c.type === "events") await deleteEvent(db, a, res.c, res.name, condOf(req), ctx);
    else await deleteTask(db, a, res.c, res.name, condOf(req), ctx);
    notify(req, a, ctx.effects);
    return reply.code(204).send();
  }

  /**
   * Apps set colours, order and default alerts of a calendar. remio keeps those in its own settings, so the change
   * is accepted and not stored: the app shows remio's values again after the next refresh.
   */
  async function proppatch(req: FastifyRequest, reply: FastifyReply, a: DavAuth, res: Res) {
    const root = parseBody(req);
    if (!root || root.name !== k(DAV, "propertyupdate")) throw new DavError(400);
    const names = [...children(root, k(DAV, "set")), ...children(root, k(DAV, "remove"))]
      .flatMap((s) => child(s, k(DAV, "prop"))?.children.map((x) => x.name) ?? []);
    return xml(reply, multistatus([response(hrefOf(a, res), names.map((n) => [n, ""] as [string, string]))]));
  }
}
