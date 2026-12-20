import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { calendars, eventAlarms, events } from "../../db/schema.js";
import { calCore, CalCoreError, type IcsEvent, type IcsParsed, type IcsWarning } from "../../lib/cal-core.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import { bumpLinksOf } from "../links/access.js";
import { calendarRole } from "../sync/engine.js";
import type { Notifier } from "../sync/notifier.js";
import { changedFields, columnsOf, ICS_FIELD_NAMES, ICS_FIELDS, ownFields, type IcsField } from "./fields.js";
import { queueNotices } from "./notices.js";
import { effectiveCreator, hiddenFrom } from "./privacy.js";
import { calendarSettings, IMPORT_HARD_MAX_MB } from "./settings.js";

type Row = typeof events.$inferSelect;
type Item = { ev: IcsEvent; key: string; existing?: Row; changed: IcsField[]; status: "new" | "changed" | "same" };
/** Rows a preview lists; the counts always cover the whole file. */
const PREVIEW_ITEMS = 500;
const CHUNK = 500;

export const keyOf = (uid: string, rid: string | null | undefined) => `${uid}\u0000${rid ?? ""}`;

/**
 * Matches a parsed file against the calendar by UID and recurrence id (D-093). A changed occurrence whose series
 * is neither in the file nor in the calendar comes in as an event of its own.
 */
export async function plan(tx: Pick<Db, "select">, calendarId: string, parsed: IcsParsed, userId: string, role: string) {
  const warnings: IcsWarning[] = [...parsed.warnings];
  const uids = [...new Set(parsed.events.map((e) => e.uid))];
  const existing = new Map<string, Row>();
  for (let i = 0; i < uids.length; i += 5000) {
    const rows = await tx.select().from(events)
      .where(and(eq(events.calendarId, calendarId), isNull(events.deletedAt), inArray(events.uid, uids.slice(i, i + 5000))));
    for (const r of rows) existing.set(keyOf(r.uid, r.recurrenceId), r);
  }
  const masterInFile = new Set(parsed.events.filter((e) => !e.recurrence_id).map((e) => e.uid));
  const items: Item[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.events) {
    let ev = raw;
    if (ev.recurrence_id && !masterInFile.has(ev.uid) && !existing.has(keyOf(ev.uid, null))) {
      ev = { ...ev, recurrence_id: null };
    }
    const key = keyOf(ev.uid, ev.recurrence_id);
    // someone else's private event (or an occurrence of their private series) is neither compared nor changed (D-091)
    const master = ev.recurrence_id ? existing.get(keyOf(ev.uid, null)) : undefined;
    const row0 = existing.get(key);
    if ((row0 && hiddenFrom(row0, master, userId, role)) || (!row0 && master && hiddenFrom(master, null, userId, role))) {
      if (!seen.has(key)) warnings.push({ uid: ev.uid, code: "protected", message: "a private event of someone else is left as it is" });
      seen.add(key);
      continue;
    }
    if (seen.has(key)) {
      warnings.push({ uid: ev.uid, code: "duplicate", message: "the event is in the file twice, the first copy is kept" });
      continue;
    }
    seen.add(key);
    const row = row0;
    // only the creator or the owner decides whether an event is private
    const changed = row ? changedFields(row, columnsOf(ev))
      .filter((n) => n !== "private" || role === "owner" || effectiveCreator(row, master) === userId) : [];
    items.push({ ev, key, existing: row, changed, status: !row ? "new" : changed.length ? "changed" : "same" });
  }
  return { items, warnings, existing };
}

const count = (items: Item[]) => ({
  new: items.filter((i) => i.status === "new").length,
  changed: items.filter((i) => i.status === "changed").length,
  same: items.filter((i) => i.status === "same").length,
});

export function bounds(ev: IcsEvent) {
  const b = calCore.bounds({ start: ev.start, start_tz: ev.start_tz, end: ev.end, end_tz: ev.end_tz, rrule: ev.rrule, rdates: ev.rdates, exdates: ev.exdates });
  return { startUtc: new Date(b.start_utc), endUtc: b.end_utc ? new Date(b.end_utc) : null };
}

/** Importing a `.ics` into a calendar (D-093): preview, apply, and undo of a whole import. */
export function importRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const params = z.object({ calendarId: z.string().uuid() });
  const opts = {
    preHandler: o.authenticate,
    bodyLimit: IMPORT_HARD_MAX_MB * 1024 * 1024 + 1024,
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
  };
  const body = z.object({ ics: z.string().min(1) }).strict();

  /** Writers only, into a remio calendar (subscriptions and CalDAV are read from outside, D-093). */
  const writable = async (tx: Pick<Db, "select">, calendarId: string, userId: string) => {
    const role = await calendarRole(tx, calendarId, userId);
    const [c] = await tx.select({ d: calendars.deletedAt, kind: calendars.kind }).from(calendars).where(eq(calendars.id, calendarId));
    if (!role || !c || c.d) throw new ApiError(404, "not_found");
    if (role !== "owner" && role !== "write") throw new ApiError(403, "forbidden");
    if (c.kind !== "local") throw new ApiError(409, "read_only_calendar");
    return role;
  };
  const read = async (raw: unknown) => {
    const { ics } = body.parse(raw);
    const { importMaxMb } = await calendarSettings(db);
    if (Buffer.byteLength(ics) > importMaxMb * 1024 * 1024) throw new ApiError(413, "too_large", `the file is larger than ${importMaxMb} MB`);
    try {
      return calCore.icsParse(ics);
    } catch (e) {
      if (e instanceof CalCoreError) throw new ApiError(400, "invalid_ics", e.message);
      throw e;
    }
  };

  app.post("/calendars/:calendarId/import/preview", opts, async (req) => {
    const { calendarId } = params.parse(req.params);
    const role = await writable(db, calendarId, req.auth.userId);
    const parsed = await read(req.body);
    const { items, warnings } = await plan(db, calendarId, parsed, req.auth.userId, role);
    return {
      calendar: { name: parsed.name, color: parsed.color },
      counts: count(items),
      items: items.slice(0, PREVIEW_ITEMS).map((i) => ({
        uid: i.ev.uid, recurrence_id: i.ev.recurrence_id, title: i.ev.title, start: i.ev.start, start_tz: i.ev.start_tz,
        rrule: i.ev.rrule, status: i.status, changed: i.changed,
      })),
      truncated: items.length > PREVIEW_ITEMS,
      warnings,
    };
  });

  app.post("/calendars/:calendarId/import", opts, async (req) => {
    const { calendarId } = params.parse(req.params);
    const userId = req.auth.userId;
    await writable(db, calendarId, userId); // before parsing: a stranger's file is not worth reading
    const parsed = await read(req.body);
    const importId = randomUUID();
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`); // assigns seq like every sync write
      const role = await writable(tx, calendarId, userId);
      const { items, warnings, existing } = await plan(tx, calendarId, parsed, userId, role);
      const s = serverHlc();
      const hlcOf = (names: string[]) => Object.fromEntries(names.map((n) => [n, s]));
      const now = new Date();

      // masters first: overrides point at them
      const ids = new Map<string, string>();
      for (const i of items) if (i.existing) ids.set(i.key, i.existing.id);
      const fresh = items.filter((i) => i.status === "new").sort((a, b) => Number(!!a.ev.recurrence_id) - Number(!!b.ev.recurrence_id));
      for (const i of fresh) ids.set(i.key, randomUUID());

      const newRows = fresh.map((i) => {
        const id = ids.get(i.key)!;
        const master = keyOf(i.ev.uid, null);
        const seriesId = i.ev.recurrence_id ? ids.get(master) ?? existing.get(master)?.id ?? null : null;
        return {
          id, calendarId, uid: i.ev.uid, seriesId, recurrenceId: i.ev.recurrence_id ?? null, createdBy: userId,
          ...columnsOf(i.ev), ...bounds(i.ev), rawIcal: i.ev.raw ?? null, importId,
          hlc: hlcOf(["uid", "series_id", "recurrence_id", "raw_ical", ...ownFields(i.ev)]),
        };
      });
      for (let k = 0; k < newRows.length; k += CHUNK) await tx.insert(events).values(newRows.slice(k, k + CHUNK) as any);

      const alarms = fresh.flatMap((i) => (i.ev.alarms ?? []).map((a) => ({
        id: randomUUID(), calendarId, eventId: ids.get(i.key)!, userId,
        offsetMin: a.offset_min ?? null, at: a.at ? new Date(a.at) : null, urgent: false,
        hlc: hlcOf(["event_id", "offset_min", "at", "urgent"]),
      })));
      for (let k = 0; k < alarms.length; k += CHUNK) await tx.insert(eventAlarms).values(alarms.slice(k, k + CHUNK));

      // a newer copy of an event wins field by field, like a push from a device
      for (const i of items.filter((x) => x.status === "changed")) {
        const cols = columnsOf(i.ev);
        const set: Record<string, unknown> = {};
        for (const n of i.changed) set[ICS_FIELDS[n]] = cols[ICS_FIELDS[n]];
        await tx.update(events).set({
          ...set, ...bounds(i.ev), rawIcal: i.ev.raw ?? null, updatedAt: now, seq: sql`nextval('change_seq')`,
          hlc: sql`${events.hlc} || ${JSON.stringify(hlcOf([...i.changed, "raw_ical"]))}::jsonb`,
        }).where(eq(events.id, i.existing!.id));
        // the occurrences and links of a series that became (or stopped being) private reach clients again
        if (i.changed.includes("private") && !i.existing!.seriesId) {
          const id = i.existing!.id;
          await tx.execute(sql`update events set seq = nextval('change_seq') where series_id = ${id} and deleted_at is null`);
          await bumpLinksOf(tx, sql`select id from events where id = ${id} or series_id = ${id}`);
        }
      }
      await queueNotices(tx, {
        calendarId, actorId: userId,
        events: [
          ...newRows.map((r) => ({ id: r.id, after: r as any })),
          ...items.filter((x) => x.status === "changed").map((x) => ({ id: x.existing!.id, before: x.existing, after: { ...x.existing, ...bounds(x.ev) } })),
        ],
      });
      return { import_id: fresh.length ? importId : null, counts: count(items), warnings };
    });
    if (result.counts.new || result.counts.changed) {
      void o.notifier.afterWrite({ calendarIds: [calendarId], origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
    }
    return result;
  });

  /** Sends the events an import created to the trash (D-042); events it only updated keep the new values. */
  app.post("/calendars/:calendarId/import/:importId/undo", { preHandler: o.authenticate }, async (req) => {
    const { calendarId, importId } = params.extend({ importId: z.string().uuid() }).parse(req.params);
    const trashed = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      await writable(tx, calendarId, req.auth.userId);
      const rows = await tx.update(events)
        .set({ deletedAt: new Date(), deletedHlc: serverHlc(), updatedAt: new Date(), seq: sql`nextval('change_seq')` })
        .where(and(eq(events.calendarId, calendarId), eq(events.importId, importId), eq(events.createdBy, req.auth.userId), isNull(events.deletedAt)))
        .returning();
      await queueNotices(tx, { calendarId, actorId: req.auth.userId, events: rows.map((r) => ({ id: r.id, before: { ...r, deletedAt: null } })) });
      return rows.length;
    });
    if (trashed) void o.notifier.afterWrite({ calendarIds: [calendarId], origin: req.auth.deviceId }).catch(() => {});
    return { trashed };
  });
}
