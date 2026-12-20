import { and, eq, ilike, isNull, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { listMembers, listRemovals, lists, tasks, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import { memberRole } from "../sync/engine.js";
import type { Notifier } from "../sync/notifier.js";
import { bumpLinksOf } from "../links/access.js";

const SEQ_TABLES = ["tags", "tasks", "task_tags", "completions", "attachments", "list_members"];

/** New member: re-stamp every live record of the list so their next pull (cursor 0) receives all of it. */
async function bumpListSeq(tx: any, listId: string) {
  await tx.execute(sql`update lists set seq = nextval('change_seq') where id = ${listId}`);
  for (const t of SEQ_TABLES) {
    await tx.execute(sql`update ${sql.identifier(t)} set seq = nextval('change_seq') where list_id = ${listId} and deleted_at is null`);
  }
  await bumpLinksOf(tx, sql`select id from tasks where list_id = ${listId}`);
}

export function listRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  const notify = (req: any, e: Parameters<Notifier["afterWrite"]>[0]) =>
    void o.notifier.afterWrite({ ...e, origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
  const listParams = z.object({ listId: z.string().uuid() });

  app.get("/users/search", pre, async (req) => {
    const { q } = z.object({ q: z.string().min(2).max(100) }).parse(req.query);
    const rows = await db.select({ id: users.id, display_name: users.displayName }).from(users)
      .where(and(eq(users.status, "active"), ne(users.id, req.auth.userId), ilike(users.displayName, `%${q.replace(/[\\%_]/g, "\\$&")}%`)))
      .orderBy(users.displayName).limit(20);
    return rows;
  });

  // names of the current members, for the sharing dialog and assignees; sync only carries user ids
  app.get("/lists/:listId/members", pre, async (req) => {
    const { listId } = listParams.parse(req.params);
    if (!(await memberRole(db, listId, req.auth.userId))) throw new ApiError(404, "not_found"); // no hint whether the list exists
    return db.select({ user_id: users.id, display_name: users.displayName, role: listMembers.role }).from(listMembers)
      .innerJoin(users, eq(users.id, listMembers.userId))
      .where(and(eq(listMembers.listId, listId), isNull(listMembers.deletedAt)))
      .orderBy(sql`${listMembers.role} = 'owner' desc`, users.displayName);
  });

  app.post("/lists/:listId/members", pre, async (req, reply) => {
    const { listId } = listParams.parse(req.params);
    const { user_id } = z.object({ user_id: z.string().uuid() }).parse(req.body);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`); // same lock as sync writes, see engine.ts
      if ((await memberRole(tx, listId, req.auth.userId)) !== "owner") throw new ApiError(403, "forbidden");
      const [l] = await tx.select({ d: lists.deletedAt }).from(lists).where(eq(lists.id, listId));
      if (!l || l.d) throw new ApiError(404, "not_found");
      const [u] = await tx.select({ s: users.status }).from(users).where(eq(users.id, user_id));
      if (u?.s !== "active") throw new ApiError(404, "not_found", "user not found");
      if (await memberRole(tx, listId, user_id)) return; // already a member: idempotent
      const s = serverHlc();
      await tx.insert(listMembers).values({
        id: randomUUID(), listId, userId: user_id, role: "member", position: "a0",
        hlc: { user_id: s, role: s, position: s, joined_at: s },
      });
      await bumpListSeq(tx, listId);
    });
    notify(req, { listIds: [listId], users: [user_id] });
    return reply.code(204).send();
  });

  app.delete("/lists/:listId/members/:userId", pre, async (req, reply) => {
    const { listId, userId } = z.object({ listId: z.string().uuid(), userId: z.string().uuid() }).parse(req.params);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const caller = await memberRole(tx, listId, req.auth.userId);
      if (!caller || (userId !== req.auth.userId && caller !== "owner")) throw new ApiError(403, "forbidden");
      const [target] = await tx.select().from(listMembers)
        .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
      if (!target) throw new ApiError(404, "not_found");
      if (target.role === "owner") throw new ApiError(409, "owner_cannot_leave", "delete the list instead");
      const s = serverHlc();
      await tx.update(listMembers)
        .set({ deletedAt: new Date(), deletedHlc: s, seq: sql`nextval('change_seq')`, updatedAt: new Date() })
        .where(eq(listMembers.id, target.id));
      // assignee must be a member (D-023): clear their assignments with a server HLC
      await tx.update(tasks)
        .set({
          assigneeId: null, seq: sql`nextval('change_seq')`, updatedAt: new Date(),
          hlc: sql`${tasks.hlc} || ${JSON.stringify({ assignee_id: s })}::jsonb`,
        })
        .where(and(eq(tasks.listId, listId), eq(tasks.assigneeId, userId), isNull(tasks.deletedAt)));
      await tx.insert(listRemovals).values({ id: randomUUID(), listId, userId });
    });
    notify(req, { listIds: [listId], users: [userId] }); // the removed user must learn about list_removed too
    return reply.code(204).send();
  });
}
