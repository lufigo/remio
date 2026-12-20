import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { devices } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import { ENTITIES, ENTITY_NAMES } from "./entities.js";
import { ensureDefaultCalendar } from "../calendar/defaults.js";
import { archive, pull, pushChange, type Effects } from "./engine.js";
import type { Notifier } from "./notifier.js";

const uuid = z.string().uuid();
const pushBody = z.object({
  device_id: uuid,
  changes: z.array(z.object({
    change_id: uuid,
    entity: z.enum(ENTITY_NAMES),
    id: uuid,
    list_id: uuid.optional(),
    calendar_id: uuid.optional(), // the container of calendar entities (D-098)
    fields: z.record(z.string().max(64), z.object({ v: z.unknown(), hlc: z.string().max(100) })).default({}),
    deleted: z.string().max(100).nullable().optional(),
    restored: z.string().max(100).nullable().optional(),
  })).max(500),
});
const pullQuery = z.object({
  cursor: z.string().regex(/^\d{1,15}$/).transform(Number),
  limit: z.coerce.number().int().min(1).max(500).default(500),
  // D-098: without it a client gets only tasks, so older app versions never see calendar entities
  modules: z.string().max(100).optional()
    .transform((v) => [...new Set((v ?? "tasks").split(",").map((m) => m.trim()))])
    .pipe(z.array(z.enum(["tasks", "calendar", "links"])).min(1)),
});

export function syncRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any }) {
  const { db } = o;

  app.post("/sync/push", {
    preHandler: o.authenticate,
    config: { rateLimit: { max: o.config.SYNC_RATE_LIMIT_MAX, timeWindow: "1 minute" } },
  }, async (req) => {
    const b = pushBody.parse(req.body);
    if (b.device_id !== req.auth.deviceId) throw new ApiError(403, "forbidden", "device_id does not match the token");
    const results = [];
    const effects: Effects = { lists: new Set(), calendars: new Set(), assigned: [] };
    const ctx = { maxAttachmentBytes: o.config.MAX_ATTACHMENT_BYTES, effects };
    for (const ch of b.changes) {
      // the container travels as calendar_id for calendar entities and as list_id for the rest
      // a link has no container: its id stands in, its ends decide the access (D-101)
      const kind = ENTITIES[ch.entity]!.container;
      const container = kind === "calendar" ? ch.calendar_id : kind === "none" ? ch.id : ch.list_id;
      if (!container) {
        results.push({ change_id: ch.change_id, status: "rejected", error: { code: "validation", message: "missing container id" } });
        continue;
      }
      results.push(await pushChange(db, req.auth, { ...ch, list_id: container } as any, ctx)); // in order: create before update
    }
    void o.notifier.afterWrite({ listIds: effects.lists, calendarIds: effects.calendars, users: [...effects.users ?? []], assigned: effects.assigned, origin: req.auth.deviceId })
      .catch((e) => req.log.warn({ err: e.message }, "notify failed")); // never blocks or fails the push
    for (const u of new Set(effects.invited ?? [])) {
      void o.notifier.calendarInvited(u).catch((e) => req.log.warn({ err: e.message }, "notify failed"));
    }
    await db.update(devices).set({ lastSyncAt: new Date() }).where(eq(devices.id, req.auth.deviceId));
    return { results, server_hlc: serverHlc() };
  });

  app.get("/archive", { preHandler: o.authenticate }, async (req) => {
    const q = z.object({
      list_id: uuid.optional(), before: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(200).default(100),
    }).parse(req.query);
    return archive(db, req.auth.userId, { listId: q.list_id, before: q.before, limit: q.limit });
  });

  app.get("/sync/pull", { preHandler: o.authenticate }, async (req) => {
    const q = pullQuery.parse(req.query);
    if (q.modules.includes("calendar")) await ensureDefaultCalendar(db, req.auth.userId);
    const res = await pull(db, req.auth.userId, q.cursor, q.limit, q.modules);
    await db.update(devices).set({ lastSyncAt: new Date(), lastSeq: BigInt(res.next_cursor) })
      .where(eq(devices.id, req.auth.deviceId));
    return res;
  });
}
