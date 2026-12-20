import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteMembers, noteShares, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import type { LiveAccess } from "./ws.js";
import { bumpLinksOf } from "../links/access.js";
import { collectionAccess, need, needMember, noteAccess, revokeLinksOf, type Exec } from "./access.js";

const uuid = z.string().uuid();
const role = z.strictObject({ role: z.enum(["editor", "viewer"]) });
const collParams = z.object({ id: uuid }), collUser = z.object({ id: uuid, userId: uuid });

/** Sharing (D-061): collection members (owner manages) and shares of a single note (owner and editor of the collection). */
export function noteSharingRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any; live: LiveAccess }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };

  /** Same lock as the tree writes; everyone whose view changed hears about it after the commit. */
  async function write(work: (tx: Exec) => Promise<{ collection: string; extra: string[] }>) {
    const r = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(3)`);
      return work(tx);
    });
    const members = await db.select({ u: noteMembers.userId }).from(noteMembers).where(eq(noteMembers.collectionId, r.collection));
    const everyone = [...new Set([...members.map((m) => m.u), ...r.extra])];
    o.notifier.notesChanged(everyone);
    o.live.revalidate();
  }
  const activeUser = async (tx: Exec, id: string) => {
    const [u] = await tx.select({ s: users.status }).from(users).where(eq(users.id, id));
    if (u?.s !== "active") throw new ApiError(404, "not_found", "user not found");
  };

  // ---- collection members ----
  app.get("/notes/collections/:id/members", pre, async (req) => {
    const { id } = collParams.parse(req.params);
    need(await collectionAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    return db.select({ user_id: users.id, display_name: users.displayName, role: noteMembers.role }).from(noteMembers)
      .innerJoin(users, eq(users.id, noteMembers.userId)).where(eq(noteMembers.collectionId, id))
      .orderBy(sql`${noteMembers.role} = 'owner' desc`, users.displayName);
  });

  // adds the user or changes the role, no confirmation from the other side (D-061)
  app.put("/notes/collections/:id/members/:userId", pre, async (req, reply) => {
    const { id, userId } = collUser.parse(req.params);
    const b = role.parse(req.body);
    await write(async (tx) => {
      const c = need(await collectionAccess(tx, req.auth.userId, id), "owner");
      if (c.trashed) throw new ApiError(409, "trashed");
      await activeUser(tx, userId);
      const [cur] = await tx.select({ r: noteMembers.role }).from(noteMembers).where(and(eq(noteMembers.collectionId, id), eq(noteMembers.userId, userId)));
      if (cur?.r === "owner") throw new ApiError(409, "owner");
      await tx.insert(noteMembers).values({ collectionId: id, userId, role: b.role })
        .onConflictDoUpdate({ target: [noteMembers.collectionId, noteMembers.userId], set: { role: b.role } });
      if (b.role === "viewer") await revokeLinksOf(tx, id, userId);
      await bumpLinksOf(tx, sql`select id from note_nodes where collection_id = ${id}`); // links to tasks and events (D-101)
      return { collection: id, extra: [userId] };
    });
    return reply.code(204).send();
  });

  // the owner removes anyone else, everyone else may leave; the owner cannot leave
  app.delete("/notes/collections/:id/members/:userId", pre, async (req, reply) => {
    const { id, userId } = collUser.parse(req.params);
    await write(async (tx) => {
      const me = need(await collectionAccess(tx, req.auth.userId, id), "owner", "editor", "viewer");
      if (userId !== req.auth.userId) need(me, "owner");
      const [cur] = await tx.select({ r: noteMembers.role }).from(noteMembers).where(and(eq(noteMembers.collectionId, id), eq(noteMembers.userId, userId)));
      if (!cur) throw new ApiError(404, "not_found");
      if (cur.r === "owner") throw new ApiError(409, "owner");
      await tx.delete(noteMembers).where(and(eq(noteMembers.collectionId, id), eq(noteMembers.userId, userId)));
      await revokeLinksOf(tx, id, userId);
      return { collection: id, extra: [userId] };
    });
    return reply.code(204).send();
  });

  // ---- shares of a single note ----
  const onNote = async (tx: Exec, userId: string, noteId: string) => {
    const a = await noteAccess(tx, userId, noteId);
    if (!a) throw new ApiError(404, "not_found");
    return a;
  };

  app.get("/notes/nodes/:id/shares", pre, async (req) => {
    const { id } = collParams.parse(req.params);
    needMember(await noteAccess(db, req.auth.userId, id), "owner", "editor");
    return db.select({ user_id: users.id, display_name: users.displayName, role: noteShares.role }).from(noteShares)
      .innerJoin(users, eq(users.id, noteShares.userId)).where(eq(noteShares.noteId, id)).orderBy(users.displayName);
  });

  app.put("/notes/nodes/:id/shares/:userId", pre, async (req, reply) => {
    const { id, userId } = collUser.parse(req.params);
    const b = role.parse(req.body);
    await write(async (tx) => {
      const a = needMember(await noteAccess(tx, req.auth.userId, id), "owner", "editor");
      if (a.kind !== "note") throw new ApiError(409, "not_a_note"); // folders are shared through their collection
      if (a.trashed) throw new ApiError(409, "trashed");
      await activeUser(tx, userId);
      const [m] = await tx.select({ r: noteMembers.role }).from(noteMembers).where(and(eq(noteMembers.collectionId, a.collectionId), eq(noteMembers.userId, userId)));
      if (m) throw new ApiError(409, "already_member");
      await tx.insert(noteShares).values({ noteId: id, userId, role: b.role, createdBy: req.auth.userId })
        .onConflictDoUpdate({ target: [noteShares.noteId, noteShares.userId], set: { role: b.role } });
      await bumpLinksOf(tx, sql`select ${id}::uuid`);
      return { collection: a.collectionId, extra: [userId] };
    });
    return reply.code(204).send();
  });

  // owner and editor of the collection remove a share, the sharee may drop it for themselves
  app.delete("/notes/nodes/:id/shares/:userId", pre, async (req, reply) => {
    const { id, userId } = collUser.parse(req.params);
    await write(async (tx) => {
      const a = await onNote(tx, req.auth.userId, id);
      if (userId !== req.auth.userId) needMember(a, "owner", "editor");
      const gone = await tx.delete(noteShares).where(and(eq(noteShares.noteId, id), eq(noteShares.userId, userId))).returning();
      if (!gone.length) throw new ApiError(404, "not_found");
      return { collection: a.collectionId, extra: [userId] };
    });
    return reply.code(204).send();
  });
}
