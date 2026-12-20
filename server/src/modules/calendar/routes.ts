import { and, eq, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendarRemovals, calendars, eventAlarms, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import { calendarRole } from "../sync/engine.js";
import type { Notifier } from "../sync/notifier.js";
import { bumpLinksOf } from "../links/access.js";

const SEQ_TABLES = ["calendar_members", "events"];
const ROLES = ["write", "read", "busy"] as const;

/** A member joined or changed role: re-stamp the calendar so their next pull sends it again, in the new projection. */
async function bumpCalendarSeq(tx: any, calendarId: string) {
  await tx.execute(sql`update calendars set seq = nextval('change_seq') where id = ${calendarId}`);
  for (const t of SEQ_TABLES) {
    await tx.execute(sql`update ${sql.identifier(t)} set seq = nextval('change_seq') where calendar_id = ${calendarId} and deleted_at is null`);
  }
  await bumpLinksOf(tx, sql`select id from events where calendar_id = ${calendarId}`);
}

/** Sharing a calendar (D-091): only the owner adds, removes and changes roles; anyone may leave. */
export function calendarRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  const notify = (req: any, calendarId: string, extra: string[] = []) =>
    void o.notifier.afterWrite({ calendarIds: [calendarId], users: extra, origin: req.auth.deviceId })
      .catch((err) => req.log.warn({ err: err.message }, "notify failed"));
  const params = z.object({ calendarId: z.string().uuid() });
  const memberParams = params.extend({ userId: z.string().uuid() });

  const liveCalendar = async (tx: any, calendarId: string) => {
    const [c] = await tx.select({ d: calendars.deletedAt, kind: calendars.kind }).from(calendars).where(eq(calendars.id, calendarId));
    if (!c || c.d) throw new ApiError(404, "not_found");
  };
  const ownerOnly = async (tx: any, calendarId: string, userId: string) => {
    if ((await calendarRole(tx, calendarId, userId)) !== "owner") throw new ApiError(403, "forbidden");
    await liveCalendar(tx, calendarId);
  };

  app.get("/calendars/:calendarId/members", pre, async (req) => {
    const { calendarId } = params.parse(req.params);
    if (!(await calendarRole(db, calendarId, req.auth.userId))) throw new ApiError(404, "not_found");
    return db.select({ user_id: users.id, display_name: users.displayName, role: calendarMembers.role }).from(calendarMembers)
      .innerJoin(users, eq(users.id, calendarMembers.userId))
      .where(and(eq(calendarMembers.calendarId, calendarId), isNull(calendarMembers.deletedAt)))
      .orderBy(sql`${calendarMembers.role} = 'owner' desc`, users.displayName);
  });

  app.post("/calendars/:calendarId/members", pre, async (req, reply) => {
    const { calendarId } = params.parse(req.params);
    const { user_id, role } = z.object({ user_id: z.string().uuid(), role: z.enum(ROLES).default("read") }).parse(req.body);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`); // same lock as sync writes, see engine.ts
      await ownerOnly(tx, calendarId, req.auth.userId);
      const [u] = await tx.select({ s: users.status }).from(users).where(eq(users.id, user_id));
      if (u?.s !== "active") throw new ApiError(404, "not_found", "user not found");
      if (await calendarRole(tx, calendarId, user_id)) throw new ApiError(409, "already_member", "change the role instead");
      const s = serverHlc();
      await tx.insert(calendarMembers).values({
        id: randomUUID(), calendarId, userId: user_id, role, position: "a0",
        hlc: { user_id: s, role: s, position: s, joined_at: s, hidden: s, color: s, default_alarms: s, notify_changes: s },
      });
      await bumpCalendarSeq(tx, calendarId);
    });
    notify(req, calendarId, [user_id]);
    void o.notifier.calendarShared(user_id).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
    return reply.code(204).send();
  });

  app.patch("/calendars/:calendarId/members/:userId", pre, async (req, reply) => {
    const { calendarId, userId } = memberParams.parse(req.params);
    const { role } = z.object({ role: z.enum(ROLES) }).parse(req.body);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      await ownerOnly(tx, calendarId, req.auth.userId);
      const current = await calendarRole(tx, calendarId, userId);
      if (!current) throw new ApiError(404, "not_found");
      if (current === "owner") throw new ApiError(409, "owner_role", "the owner keeps the owner role");
      if (current === role) return;
      await tx.update(calendarMembers)
        .set({ role, seq: sql`nextval('change_seq')`, updatedAt: new Date(), hlc: sql`${calendarMembers.hlc} || ${JSON.stringify({ role: serverHlc() })}::jsonb` })
        .where(and(eq(calendarMembers.calendarId, calendarId), eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)));
      await bumpCalendarSeq(tx, calendarId); // the member's projection changes (busy <-> read)
    });
    notify(req, calendarId);
    return reply.code(204).send();
  });

  app.delete("/calendars/:calendarId/members/:userId", pre, async (req, reply) => {
    const { calendarId, userId } = memberParams.parse(req.params);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const caller = await calendarRole(tx, calendarId, req.auth.userId);
      if (!caller || (userId !== req.auth.userId && caller !== "owner")) throw new ApiError(403, "forbidden");
      const [target] = await tx.select().from(calendarMembers)
        .where(and(eq(calendarMembers.calendarId, calendarId), eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt)));
      if (!target) throw new ApiError(404, "not_found");
      if (target.role === "owner") throw new ApiError(409, "owner_cannot_leave", "delete the calendar instead");
      const s = serverHlc();
      await tx.update(calendarMembers)
        .set({ deletedAt: new Date(), deletedHlc: s, seq: sql`nextval('change_seq')`, updatedAt: new Date() })
        .where(eq(calendarMembers.id, target.id));
      // reminders are personal (D-092): the member's own go with them
      await tx.update(eventAlarms)
        .set({ deletedAt: new Date(), deletedHlc: s, seq: sql`nextval('change_seq')`, updatedAt: new Date() })
        .where(and(eq(eventAlarms.calendarId, calendarId), eq(eventAlarms.userId, userId), isNull(eventAlarms.deletedAt)));
      await tx.insert(calendarRemovals).values({ id: randomUUID(), calendarId, userId });
    });
    notify(req, calendarId, [userId]); // the removed user must learn about calendar_removed too
    return reply.code(204).send();
  });
}
