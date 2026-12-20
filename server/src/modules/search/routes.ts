import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { eventContentVisible } from "../calendar/privacy.js";
import { searchNotes, searchWords, snippet } from "../notes/routes.js";

const MODULES = ["tasks", "calendar", "notes"] as const;
type Mod = (typeof MODULES)[number];

/**
 * One search over tasks, events and notes (D-095), the same rules as the notes search: unaccented words, each a
 * prefix. Clients search what they hold offline themselves and ask here for the rest (older events, archived tasks).
 * Only what the user sees with content: no busy time, no private events of others (D-091).
 */
export function searchRoutes(app: FastifyInstance, o: { db: Db; authenticate: any }) {
  const { db } = o;
  const query = z.object({
    q: z.string().trim().min(1).max(200),
    modules: z.string().max(100).optional()
      .transform((v) => [...new Set((v ?? MODULES.join(",")).split(",").map((m) => m.trim()))])
      .pipe(z.array(z.enum(MODULES)).min(1)),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  });

  app.get("/search", { preHandler: o.authenticate, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req) => {
    const { q, modules, limit } = query.parse(req.query);
    const userId = req.auth.userId;
    const words = searchWords(q);
    const want = (m: Mod) => modules.includes(m);
    const out: { tasks?: unknown[]; events?: unknown[]; notes?: unknown[] } = {};
    if (!words.length) {
      for (const m of modules) out[m === "calendar" ? "events" : m] = [];
      return out;
    }
    const tsq = words.map((w) => `${w}:*`).join(" & ");

    if (want("tasks")) {
      const { rows } = await db.execute(sql`
        with q as (select to_tsquery('simple', unaccent(${tsq})) as q)
        select t.id, t.list_id, t.title, t.notes, t.remind_date, t.completed_at,
          to_tsvector('simple', unaccent(t.title)) @@ q.q as in_title
        from tasks t
        join list_members m on m.list_id = t.list_id and m.user_id = ${userId} and m.deleted_at is null
        join lists l on l.id = t.list_id and l.deleted_at is null, q
        where t.deleted_at is null and to_tsvector('simple', unaccent(t.title || ' ' || t.notes)) @@ q.q
        order by in_title desc, (t.completed_at is null) desc, t.updated_at desc limit ${limit}`);
      out.tasks = (rows as any[]).map((r) => ({
        id: r.id, list_id: r.list_id, title: r.title, remind_date: r.remind_date, completed: !!r.completed_at,
        snippet: r.in_title ? "" : snippet(r.notes ?? "", words),
      }));
    }

    if (want("calendar")) {
      // upcoming first, nearest on top, then the past, latest on top
      const { rows } = await db.execute(sql`
        with q as (select to_tsquery('simple', unaccent(${tsq})) as q)
        select e.id, e.calendar_id, e.series_id, e.title, e.location, e.notes, e.start, e.start_tz, e.rrule, e.start_utc, e.end_utc,
          to_tsvector('simple', unaccent(e.title)) @@ q.q as in_title
        from events e
        join calendar_members m on m.calendar_id = e.calendar_id and m.user_id = ${userId} and m.deleted_at is null
        join calendars c on c.id = e.calendar_id and c.deleted_at is null, q
        where e.deleted_at is null and ${eventContentVisible(userId)}
          and to_tsvector('simple', unaccent(e.title || ' ' || coalesce(e.location, '') || ' ' || e.notes)) @@ q.q
        order by in_title desc, (coalesce(e.end_utc, 'infinity') >= now()) desc,
          case when coalesce(e.end_utc, 'infinity') >= now() then e.start_utc end asc, e.start_utc desc
        limit ${limit}`);
      out.events = (rows as any[]).map((r) => ({
        id: r.id, calendar_id: r.calendar_id, series_id: r.series_id, title: r.title, location: r.location,
        start: r.start, start_tz: r.start_tz, recurring: !!r.rrule,
        snippet: r.in_title ? "" : snippet([r.location, r.notes].filter(Boolean).join(" · "), words),
      }));
    }

    if (want("notes")) out.notes = await searchNotes(db, userId, q, limit);
    return out;
  });
}
