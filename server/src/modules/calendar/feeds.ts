import { and, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendars, eventAlarms, events, icsFeeds, listMembers, tasks, users } from "../../db/schema.js";
import { calCore, type IcsEvent } from "../../lib/cal-core.js";
import { ApiError } from "../../lib/errors.js";
import { calendarRole } from "../sync/engine.js";
import { ICS_FIELDS, ICS_FIELD_NAMES } from "./fields.js";
import { calendarSettings } from "./settings.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const BUSY_TITLE = { cs: "Obsazeno", en: "Busy" } as const;
/** Subscribers poll; nothing older than this is served from their cache. */
const MAX_AGE_S = 300;
/** `fetched_at` is written at most this often, not on every poll. */
const FETCHED_EVERY_MS = 5 * 60_000;

type Feed = typeof icsFeeds.$inferSelect;
type EventRow = typeof events.$inferSelect;

/**
 * An event row as cal-core writes it. An override takes the fields it never set from its master (D-101); a busy
 * view keeps only when (D-091): the time, the rule and the status, under a neutral title.
 */
export function toIcs(row: EventRow, master: EventRow | undefined, o: { busy: boolean; busyTitle: string; alarms?: IcsEvent["alarms"] }): Partial<IcsEvent> {
  const pick = (name: keyof typeof ICS_FIELDS) => {
    const col = ICS_FIELDS[name];
    const own = !master || name in (row.hlc ?? {});
    return (own ? (row as any)[col] : (master as any)[col]) ?? undefined;
  };
  const e: Record<string, unknown> = { uid: row.uid, recurrence_id: row.recurrenceId };
  for (const n of ICS_FIELD_NAMES) e[n] = pick(n);
  if (row.recurrenceId) e.rrule = null; // an override is one occurrence even where the master recurs
  if (o.busy) {
    for (const n of ["location", "url", "conference_url"] as const) e[n] = null;
    e.notes = "";
    e.title = o.busyTitle;
    e.private = false;
  } else {
    e.alarms = o.alarms ?? [];
  }
  return e as Partial<IcsEvent>;
}

/** Built feed, or null when the link no longer leads anywhere (calendar gone, owner changed, export off). */
export async function buildFeed(db: Db, feed: Feed): Promise<{ name: string; body: string } | null> {
  const [user] = await db.select({ status: users.status, prefs: users.prefs, name: users.displayName }).from(users).where(eq(users.id, feed.userId));
  if (user?.status !== "active") return null;
  const locale = ((user.prefs as { locale?: string } | null)?.locale === "en" ? "en" : "cs") as keyof typeof BUSY_TITLE;
  const busyTitle = BUSY_TITLE[locale];

  // calendars in the feed and the role the user has in each
  const roleRows = await db.select({ id: calendars.id, name: calendars.name, color: calendars.color, role: calendarMembers.role, hidden: calendarMembers.hidden })
    .from(calendarMembers).innerJoin(calendars, eq(calendars.id, calendarMembers.calendarId))
    .where(and(
      eq(calendarMembers.userId, feed.userId), isNull(calendarMembers.deletedAt), isNull(calendars.deletedAt),
      feed.calendarId ? eq(calendars.id, feed.calendarId) : eq(calendarMembers.hidden, false),
    ));
  if (feed.calendarId && roleRows[0]?.role !== "owner") return null;
  const roles = new Map(roleRows.map((r) => [r.id, r.role]));
  const ids = [...roles.keys()];

  const rows = ids.length ? await db.select().from(events).where(and(inArray(events.calendarId, ids), isNull(events.deletedAt))) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  // reminders are personal (D-092): only the personal link carries the user's own
  const alarms = new Map<string, IcsEvent["alarms"]>();
  if (!feed.calendarId && ids.length && feed.detail === "full") {
    const a = await db.select().from(eventAlarms)
      .where(and(inArray(eventAlarms.calendarId, ids), eq(eventAlarms.userId, feed.userId), isNull(eventAlarms.deletedAt)));
    for (const r of a) {
      const list = alarms.get(r.eventId) ?? [];
      list.push(r.at ? { at: r.at.toISOString() } : { offset_min: r.offsetMin ?? 0 });
      alarms.set(r.eventId, list);
    }
  }
  const out: Partial<IcsEvent>[] = [];
  for (const r of rows) {
    const master = r.seriesId ? byId.get(r.seriesId) : undefined;
    if (r.seriesId && !master) continue; // the series is in the trash
    const role = roles.get(r.calendarId);
    const priv = master && !("private" in (r.hlc ?? {})) ? master.private : r.private;
    const creator = (master ?? r).createdBy;
    // a public per-calendar link never shows private events; the personal link shows the user's own
    const busy = feed.detail === "busy" || role === "busy" || (priv && (!!feed.calendarId || (creator !== feed.userId && role !== "owner")));
    out.push(toIcs(r, master, { busy, busyTitle, alarms: alarms.get(r.id) }));
  }

  if (!feed.calendarId && feed.includeTasks) {
    // tasks with a date, not done, in the user's lists: floating time as in the app (D-009)
    const mine = db.select({ id: listMembers.listId }).from(listMembers).where(and(eq(listMembers.userId, feed.userId), isNull(listMembers.deletedAt)));
    const t = await db.select({ id: tasks.id, title: tasks.title, date: tasks.remindDate, time: tasks.remindTime })
      .from(tasks).where(and(inArray(tasks.listId, mine), isNull(tasks.deletedAt), isNull(tasks.completedAt), isNotNull(tasks.remindDate)));
    for (const x of t) {
      const start = x.time ? `${x.date}T${x.time.slice(0, 8)}` : x.date!;
      const end = x.time ? start : new Date(Date.parse(`${x.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      out.push({ uid: `task-${x.id}@remio`, title: feed.detail === "busy" ? busyTitle : x.title, start, end, transparency: "free" });
    }
  }

  // DTSTAMP is the last change, so an unchanged calendar is the same file and its ETag holds
  const last = [feed.createdAt.getTime(), ...rows.map((r) => r.updatedAt.getTime())].reduce((a, b) => Math.max(a, b));
  const name = feed.calendarId ? roleRows[0]!.name : `remio – ${user.name}`;
  const body = calCore.icsWrite({
    name, color: feed.calendarId ? roleRows[0]!.color : null, refresh_min: 60,
    now: new Date(last).toISOString().replace(/\.\d{3}Z$/, "Z"), events: out,
  });
  return { name, body };
}

const feedOut = (f: Feed | undefined, available: boolean) => ({
  available, enabled: !!f, detail: f?.detail ?? null, include_tasks: f?.includeTasks ?? false,
  created_at: f?.createdAt ?? null, fetched_at: f?.fetchedAt ?? null,
});

/** Secret ICS links (D-093, D-100): manage them signed in, read them with the token alone. */
export function feedRoutes(app: FastifyInstance, o: { db: Db; config: Config; authenticate: any }) {
  const { db, config } = o;
  const pre = { preHandler: o.authenticate };
  const params = z.object({ calendarId: z.string().uuid() });
  const body = z.object({ detail: z.enum(["full", "busy"]).default("full"), include_tasks: z.boolean().default(false) }).strict();
  const patch = z.object({ detail: z.enum(["full", "busy"]), include_tasks: z.boolean() }).partial().strict();

  const url = (token: string) => {
    const https = `${config.PUBLIC_URL.replace(/\/$/, "")}/api/v1/ics/${token}.ics`;
    return { url: https, webcal_url: https.replace(/^https?:\/\//, "webcal://") };
  };
  const find = async (userId: string, calendarId: string | null) =>
    (await db.select().from(icsFeeds).where(and(eq(icsFeeds.userId, userId), calendarId ? eq(icsFeeds.calendarId, calendarId) : isNull(icsFeeds.calendarId))))[0];
  const owner = async (userId: string, calendarId: string) => {
    const [c] = await db.select({ d: calendars.deletedAt, kind: calendars.kind }).from(calendars).where(eq(calendars.id, calendarId));
    if (!c || c.d || (await calendarRole(db, calendarId, userId)) === undefined) throw new ApiError(404, "not_found");
    if ((await calendarRole(db, calendarId, userId)) !== "owner") throw new ApiError(403, "forbidden");
  };
  /** A new token: the only time it is shown. An existing link of the same scope stops working. */
  const issue = async (userId: string, calendarId: string | null, b: z.infer<typeof body>) => {
    if (!(await calendarSettings(db)).icsExport) throw new ApiError(409, "ics_export_disabled", "the administrator turned ICS export off");
    const token = randomBytes(32).toString("base64url");
    const row = await db.transaction(async (tx) => {
      await tx.delete(icsFeeds).where(and(eq(icsFeeds.userId, userId), calendarId ? eq(icsFeeds.calendarId, calendarId) : isNull(icsFeeds.calendarId)));
      if (calendarId) await tx.delete(icsFeeds).where(eq(icsFeeds.calendarId, calendarId)); // a link left by a former owner
      const [r] = await tx.insert(icsFeeds).values({
        id: randomUUID(), userId, calendarId, detail: b.detail, includeTasks: !calendarId && b.include_tasks, tokenHash: sha(token),
      }).returning();
      return r!;
    });
    return { ...feedOut(row, true), ...url(token) };
  };
  const change = async (userId: string, calendarId: string | null, p: z.infer<typeof patch>) => {
    const f = await find(userId, calendarId);
    if (!f) throw new ApiError(404, "not_found");
    const [r] = await db.update(icsFeeds)
      .set({ ...(p.detail ? { detail: p.detail } : {}), ...(p.include_tasks !== undefined && !calendarId ? { includeTasks: p.include_tasks } : {}) })
      .where(eq(icsFeeds.id, f.id)).returning();
    return feedOut(r, (await calendarSettings(db)).icsExport);
  };

  app.get("/calendars/:calendarId/ics", pre, async (req) => {
    const { calendarId } = params.parse(req.params);
    await owner(req.auth.userId, calendarId);
    return feedOut(await find(req.auth.userId, calendarId), (await calendarSettings(db)).icsExport);
  });
  app.post("/calendars/:calendarId/ics", pre, async (req) => {
    const { calendarId } = params.parse(req.params);
    await owner(req.auth.userId, calendarId);
    return issue(req.auth.userId, calendarId, { ...body.parse(req.body ?? {}), include_tasks: false });
  });
  app.patch("/calendars/:calendarId/ics", pre, async (req) => {
    const { calendarId } = params.parse(req.params);
    await owner(req.auth.userId, calendarId);
    return change(req.auth.userId, calendarId, patch.parse(req.body));
  });
  app.delete("/calendars/:calendarId/ics", pre, async (req, reply) => {
    const { calendarId } = params.parse(req.params);
    await owner(req.auth.userId, calendarId);
    await db.delete(icsFeeds).where(eq(icsFeeds.calendarId, calendarId));
    return reply.code(204).send();
  });

  app.get("/me/ics", pre, async (req) => feedOut(await find(req.auth.userId, null), (await calendarSettings(db)).icsExport));
  app.post("/me/ics", pre, async (req) => issue(req.auth.userId, null, body.parse(req.body ?? {})));
  app.patch("/me/ics", pre, async (req) => change(req.auth.userId, null, patch.parse(req.body)));
  app.delete("/me/ics", pre, async (req, reply) => {
    await db.delete(icsFeeds).where(and(eq(icsFeeds.userId, req.auth.userId), isNull(icsFeeds.calendarId)));
    return reply.code(204).send();
  });

  // The token is the whole secret: logs show `/ics/:token` (logUrl), responses are not indexed or referred on.
  const file = z.object({ file: z.string().regex(/^[A-Za-z0-9_-]{43}(\.ics)?$/) });
  app.get("/ics/:file", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const gone = () => reply.code(404).header("cache-control", "no-store").send({ code: "not_found", message: "Not found" });
    const p = file.safeParse(req.params);
    if (!p.success) return gone();
    const [feed] = await db.select().from(icsFeeds).where(eq(icsFeeds.tokenHash, sha(p.data.file.replace(/\.ics$/, ""))));
    if (!feed || !(await calendarSettings(db)).icsExport) return gone();
    const built = await buildFeed(db, feed);
    if (!built) return gone();
    if (!feed.fetchedAt || Date.now() - feed.fetchedAt.getTime() > FETCHED_EVERY_MS) {
      await db.update(icsFeeds).set({ fetchedAt: new Date() })
        .where(and(eq(icsFeeds.id, feed.id), or(isNull(icsFeeds.fetchedAt), gt(sql`now() - ${icsFeeds.fetchedAt}`, sql`interval '1 minute'`))));
    }
    const etag = `"${sha(built.body).slice(0, 32)}"`;
    reply
      .header("etag", etag)
      .header("cache-control", `private, max-age=${MAX_AGE_S}`)
      .header("referrer-policy", "no-referrer")
      .header("x-robots-tag", "noindex, nofollow");
    if (req.headers["if-none-match"] === etag) return reply.code(304).send();
    const filename = built.name.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "calendar";
    return reply
      .header("content-type", "text/calendar; charset=utf-8")
      .header("content-disposition", `inline; filename="calendar.ics"; filename*=UTF-8''${encodeURIComponent(filename)}.ics`)
      .send(built.body);
  });
}
