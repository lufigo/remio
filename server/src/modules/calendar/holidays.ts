import { and, eq, isNull, max, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendars, users } from "../../db/schema.js";
import { calCore, type IcsEvent, type IcsParsed } from "../../lib/cal-core.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import type { Notifier } from "../sync/notifier.js";
import { applyFeed } from "./subscriptions.js";

/**
 * Public holidays (D-093, stage 2) as a calendar of kind `holidays`: cal-core generates them from each country's
 * rules, the server writes them like a subscribed file, read-only, so every client gets them through sync with no
 * extra code. Covers the year before the calendar was made to two years ahead; a daily job moves the end forward
 * and takes new rules from a new cal-core and the owner's language.
 */
const AHEAD = 2;
const MAX_PER_USER = 10;

type Lang = "cs" | "en";
const langOf = (prefs: unknown): Lang => ((prefs as { locale?: string } | null)?.locale === "en" ? "en" : "cs");
const yearOf = (d: Date) => d.getUTCFullYear();

const nextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** The holidays of a region as the events of a parsed file, all day and free, one UID per holiday and year. */
export function holidayFeed(region: string, from: number, to: number, lang: Lang): IcsParsed {
  const events: IcsEvent[] = calCore.holidays({ region, from, to, lang }).map((h) => ({
    uid: `${region.toLowerCase()}-${h.date.slice(0, 4)}-${h.key}@holidays.remio`,
    recurrence_id: null, title: h.name, location: null,
    // a holiday that is not a day off (Slovakia) says so, the clients show the notes as they are
    notes: h.day_off ? "" : lang === "cs" ? "Není dnem pracovního volna." : "Not a day off.",
    url: null, conference_url: null,
    start: h.date, start_tz: null, end: nextDay(h.date), end_tz: null,
    rrule: null, rdates: [], exdates: [], status: "confirmed", transparency: "free",
    color: null, private: false, sequence: 0, last_modified: null, alarms: [],
  }));
  return { name: null, color: null, timezone: null, events, warnings: [] };
}

/** Writes a holiday calendar's years again; returns whether anything changed. Runs under the sync lock. */
async function fill(tx: any, c: { id: string; ownerId: string; holidayRegion: string | null; createdAt: Date }, lang: Lang) {
  const from = Math.min(yearOf(c.createdAt), yearOf(new Date())) - 1;
  const n = await applyFeed(tx, c.id, c.ownerId, holidayFeed(c.holidayRegion!, from, yearOf(new Date()) + AHEAD, lang));
  return n.added + n.changed + n.removed > 0;
}

/** The daily job: every holiday calendar, with the owner's current language. */
export async function refreshHolidays(db: Db, notifier: Notifier) {
  const cals = await db.select({ id: calendars.id, ownerId: calendars.ownerId, holidayRegion: calendars.holidayRegion, createdAt: calendars.createdAt, prefs: users.prefs })
    .from(calendars).innerJoin(users, eq(users.id, calendars.ownerId))
    .where(and(eq(calendars.kind, "holidays"), isNull(calendars.deletedAt)));
  const changed: string[] = [];
  for (const c of cals) {
    const did = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      return fill(tx, c, langOf(c.prefs));
    });
    if (did) changed.push(c.id);
  }
  if (changed.length) await notifier.afterWrite({ calendarIds: changed }).catch(() => {});
  return changed.length;
}

export function holidayRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  const lang = async (userId: string) => {
    const [u] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, userId));
    return langOf(u?.prefs);
  };

  app.get("/calendars/holidays/regions", pre, async (req) => calCore.holidayRegions(await lang(req.auth.userId)));

  app.post("/calendars/holidays", pre, async (req, reply) => {
    const regions = calCore.holidayRegions("en").map((r) => r.code);
    const b = z.object({
      region: z.string().refine((r) => regions.includes(r), "unknown region"),
      name: z.string().trim().min(1).max(200).optional(), color: z.string().max(32).optional(),
    }).strict().parse(req.body);
    const userId = req.auth.userId;
    const l = await lang(userId);
    const regionName = calCore.holidayRegions(l).find((r) => r.code === b.region)!.name.split(" (")[0];
    const id = randomUUID();
    const added = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const mine = await tx.select({ region: calendars.holidayRegion }).from(calendars)
        .where(and(eq(calendars.ownerId, userId), eq(calendars.kind, "holidays"), isNull(calendars.deletedAt)));
      if (mine.some((c) => c.region === b.region)) throw new ApiError(409, "holidays_exists", "this region is already among your calendars");
      if (mine.length >= MAX_PER_USER) throw new ApiError(409, "holidays_limit", `at most ${MAX_PER_USER} holiday calendars`);
      const [{ last }] = await tx.select({ last: max(calendarMembers.position) }).from(calendarMembers)
        .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt))) as [{ last: string | null }];
      const position = `${last ?? "a0"}V`;
      const s = serverHlc();
      const now = new Date();
      await tx.insert(calendars).values({
        id, ownerId: userId, name: b.name ?? (l === "cs" ? `Svátky (${regionName})` : `Holidays (${regionName})`),
        color: b.color ?? "#c0204a", icon: "confetti", position, kind: "holidays", holidayRegion: b.region, createdAt: now,
        hlc: { name: s, color: s, icon: s, position: s, kind: s, holiday_region: s },
      });
      await tx.insert(calendarMembers).values({
        id: randomUUID(), calendarId: id, userId, role: "owner", position, defaultAlarms: { timed: [], all_day: [] },
        hlc: { user_id: s, role: s, position: s, joined_at: s, hidden: s, color: s, default_alarms: s, notify_changes: s },
      });
      await fill(tx, { id, ownerId: userId, holidayRegion: b.region, createdAt: now }, l);
      return (await tx.execute(sql`select count(*)::int n from events where calendar_id = ${id}`)).rows[0] as { n: number };
    });
    void o.notifier.afterWrite({ calendarIds: [id], origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
    return reply.code(201).send({ calendar_id: id, counts: { new: added.n } });
  });
}
