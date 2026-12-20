import { and, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { availability, calendarMembers, calendars, eventAttendees, events, users, type WeekHours } from "../../db/schema.js";
import { calCore } from "../../lib/cal-core.js";
import { calendarSettings } from "./settings.js";

/**
 * Free time (D-097, D-108). Busy time is worked out from events here, on the server, for two readers: "Najít čas" of
 * another remio user (only blocks, only of people who turned it on and let the instance see it) and booking pages.
 */

// ---------- time in a zone ----------
const fmts = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    fmts.set(tz, f);
  }
  return f;
}
export function validTz(tz: string) {
  if (!tz || tz.length > 64) return false;
  try { fmt(tz); return true; } catch { return false; }
}
type Parts = { y: number; mo: number; d: number; h: number; mi: number; s: number };
function partsOf(t: number, tz: string): Parts {
  const p: Record<string, number> = {};
  for (const x of fmt(tz).formatToParts(new Date(t))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { y: p.year!, mo: p.month!, d: p.day!, h: p.hour! % 24, mi: p.minute!, s: p.second! };
}
const offsetMs = (t: number, tz: string) => {
  const p = partsOf(t, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(t / 1000) * 1000;
};
/** A wall-clock time in the zone as an instant; a time in a spring-forward gap moves on by the gap. */
export function zonedToUtc(day: string, time: string, tz: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMs(guess, tz);
  const o2 = offsetMs(t, tz);
  if (guess - o2 !== t) t = guess - o2;
  return t;
}
const pad = (n: number) => String(n).padStart(2, "0");
/** The local date (YYYY-MM-DD) and time (HH:MM) of an instant in the zone. */
export function localOf(t: number, tz: string) {
  const p = partsOf(t, tz);
  return { day: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}`, iso: `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:00` };
}
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 1 Monday … 7 Sunday. */
export const weekday = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

// ---------- working hours ----------
export const DEFAULT_HOURS: WeekHours = Object.fromEntries([1, 2, 3, 4, 5].map((d) => [String(d), [["09:00", "17:00"]]])) as WeekHours;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/);
export const weekHoursSchema = z.partialRecord(z.enum(["1", "2", "3", "4", "5", "6", "7"]), z.array(z.tuple([hhmm, hhmm])).max(4))
  .refine((w) => Object.values(w).every((rs) => rs!.every(([a, b]) => a < b)), "a range must end after it starts");

// ---------- busy time ----------
export type Interval = [number, number];
export function merge(xs: Interval[]): Interval[] {
  const s = [...xs].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const x of s) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
    else out.push([x[0], x[1]]);
  }
  return out;
}
export const overlaps = (busy: Interval[], a: number, b: number) => busy.some(([s, e]) => s < b && e > a);

type Avail = typeof availability.$inferSelect;
export async function availabilityOf(db: Pick<Db, "select">, userId: string): Promise<Avail | undefined> {
  const [r] = await db.select().from(availability).where(eq(availability.userId, userId));
  return r;
}

/**
 * The calendars whose events make the user busy: the ones they chose, while they are still a member, or else every
 * visible calendar they own or write to (not public holidays: a holiday is not a meeting).
 */
export async function countedCalendars(db: Pick<Db, "select">, userId: string, a?: Avail): Promise<string[]> {
  const mine = await db.select({ id: calendars.id, role: calendarMembers.role, hidden: calendarMembers.hidden, kind: calendars.kind })
    .from(calendarMembers).innerJoin(calendars, eq(calendars.id, calendarMembers.calendarId))
    .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt), isNull(calendars.deletedAt)));
  if (a?.enabled) return mine.filter((m) => a.calendarIds.includes(m.id)).map((m) => m.id);
  return mine.filter((m) => !m.hidden && (m.role === "owner" || m.role === "write") && m.kind !== "holidays").map((m) => m.id);
}

type EventRow = typeof events.$inferSelect;
const own = (r: EventRow, field: string) => field in (r.hlc ?? {});

/** Busy intervals of the user in [from, to), merged; no titles ever leave this function. */
export async function busyOf(db: Pick<Db, "select">, userId: string, from: number, to: number, o: { tz?: string; calendarIds?: string[]; excludeEventId?: string | null } = {}): Promise<Interval[]> {
  const a = await availabilityOf(db, userId);
  const tz = o.tz ?? a?.timezone ?? "UTC";
  const ids = o.calendarIds ?? (await countedCalendars(db, userId, a));
  const invited = db.select({ id: eventAttendees.eventId }).from(eventAttendees)
    .where(and(eq(eventAttendees.userId, userId), isNull(eventAttendees.deletedAt), inArray(eventAttendees.response, ["accepted", "tentative"])));
  const masters = await db.select().from(events).where(and(
    ids.length ? or(inArray(events.calendarId, ids), inArray(events.id, invited)) : inArray(events.id, invited),
    isNull(events.deletedAt), isNull(events.seriesId), ne(events.status, "cancelled"), ne(events.transparency, "free"),
    o.excludeEventId ? ne(events.id, o.excludeEventId) : undefined, // a booking being moved does not block itself
    lt(events.startUtc, new Date(to)), or(isNull(events.endUtc), gt(events.endUtc, new Date(from))),
  ));
  if (!masters.length) return [];
  const recurring = masters.filter((m) => m.rrule || m.rdates.length).map((m) => m.id);
  const ovs = recurring.length
    ? await db.select().from(events).where(and(inArray(events.seriesId, recurring), isNull(events.deletedAt)))
    : [];
  const out: Interval[] = [];
  for (const m of masters) {
    const mine = ovs.filter((x) => x.seriesId === m.id);
    try {
      const r = calCore.expand({
        series: { start: m.start, start_tz: m.startTz, end: m.end, end_tz: m.endTz, rrule: m.rrule, rdates: m.rdates, exdates: m.exdates },
        overrides: mine.map((x) => ({ id: x.id, recurrence_id: x.recurrenceId, start: x.start, start_tz: x.startTz, end: x.end, end_tz: x.endTz })),
        from: new Date(from).toISOString(), to: new Date(to).toISOString(), viewer_tz: tz, limit: 1000,
      });
      for (const occ of r.occurrences) {
        const ov = occ.override_id ? mine.find((x) => x.id === occ.override_id) : undefined;
        if (ov && ((own(ov, "status") && ov.status === "cancelled") || (own(ov, "transparency") && ov.transparency === "free"))) continue;
        out.push([Date.parse(occ.start_utc), Date.parse(occ.end_utc)]);
      }
    } catch { /* a series cal-core cannot read makes nobody busy */ }
  }
  return merge(out.map(([s, e]) => [Math.max(s, from), Math.min(e, to)] as Interval).filter(([s, e]) => e > s));
}

/** Whether `viewer` may see the busy blocks of `target` (D-108: only people who turned it on for the instance). */
export async function canSeeBusy(db: Pick<Db, "select">, viewer: string, target: string) {
  if (viewer === target) return true;
  const a = await availabilityOf(db, target);
  if (!a?.enabled || a.visibility !== "instance") return false;
  const [u] = await db.select({ s: users.status }).from(users).where(eq(users.id, target));
  return u?.s === "active";
}

/** A member of the event's calendar or someone invited to it. */
async function takesPart(db: Pick<Db, "select">, userId: string, eventId: string) {
  const [ev] = await db.select({ cal: events.calendarId }).from(events).where(and(eq(events.id, eventId), isNull(events.deletedAt)));
  if (!ev) return false;
  const [m] = await db.select({ id: calendarMembers.calendarId }).from(calendarMembers)
    .where(and(eq(calendarMembers.calendarId, ev.cal), eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)));
  if (m) return true;
  const [a] = await db.select({ id: eventAttendees.id }).from(eventAttendees)
    .where(and(eq(eventAttendees.eventId, eventId), eq(eventAttendees.userId, userId), isNull(eventAttendees.deletedAt)));
  return !!a;
}

// ---------- routes ----------
const RANGE_MAX_MS = 42 * 86_400_000; // six weeks: a month view with the days around it
const PEOPLE_MAX = 20;

export function availabilityRoutes(app: FastifyInstance, o: { db: Db; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };

  const view = async (userId: string) => {
    const a = await availabilityOf(db, userId);
    const s = await calendarSettings(db);
    return {
      enabled: a?.enabled ?? false,
      visibility: a?.visibility ?? "nobody",
      calendar_ids: a ? await countedCalendars(db, userId, a) : await countedCalendars(db, userId),
      hours: a?.hours ?? DEFAULT_HOURS,
      timezone: a?.timezone ?? null,
      free_busy_allowed: s.freeBusy,
    };
  };

  app.get("/calendar/availability", pre, async (req: any) => view(req.auth.userId));

  app.put("/calendar/availability", pre, async (req: any) => {
    const b = z.object({
      enabled: z.boolean(), visibility: z.enum(["nobody", "instance"]),
      calendar_ids: z.array(z.string().uuid()).max(200), hours: weekHoursSchema, timezone: z.string().refine(validTz),
    }).strict().parse(req.body);
    const userId = req.auth.userId as string;
    // only calendars the user is a member of; others are dropped, not refused (one may have just been left)
    const mine = new Set((await db.select({ id: calendarMembers.calendarId }).from(calendarMembers)
      .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)))).map((r) => r.id));
    const row = {
      enabled: b.enabled, visibility: b.visibility, calendarIds: [...new Set(b.calendar_ids)].filter((id) => mine.has(id)),
      hours: b.hours as WeekHours, timezone: b.timezone, updatedAt: new Date(),
    };
    await db.insert(availability).values({ userId, ...row }).onConflictDoUpdate({ target: availability.userId, set: row });
    return view(userId);
  });

  /** "Najít čas" (D-108): busy blocks of people, or `known: false` for those who do not share them. */
  app.post("/calendar/freebusy", { ...pre, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req: any) => {
    const b = z.object({
      user_ids: z.array(z.string().uuid()).min(1).max(PEOPLE_MAX), from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }),
      exclude_event_id: z.string().uuid().optional(),
    }).strict().parse(req.body);
    const from = Date.parse(b.from), to = Date.parse(b.to);
    if (!(to > from) || to - from > RANGE_MAX_MS) return { users: [] };
    const allowed = (await calendarSettings(db)).freeBusy;
    const me = req.auth.userId as string;
    // the event being rescheduled does not block itself, for anyone; only an event the asker takes part in
    const exclude = b.exclude_event_id && (await takesPart(db, me, b.exclude_event_id)) ? b.exclude_event_id : null;
    const out = [];
    for (const id of [...new Set(b.user_ids)]) {
      const known = id === me || (allowed && (await canSeeBusy(db, me, id)));
      const busy = known ? await busyOf(db, id, from, to, { excludeEventId: exclude }) : [];
      out.push({ user_id: id, known, busy: busy.map(([s, e]) => ({ start: new Date(s).toISOString(), end: new Date(e).toISOString() })) });
    }
    return { users: out };
  });
}
