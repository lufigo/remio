import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import type { Db } from "../../db/index.js";
import { listMembers, noteDocs, noteNodes, noteRefs, noteTaskLinks, tasks } from "../../db/schema.js";
import { need, noteAccess } from "./access.js";

const LIMIT = 100;

/** Notes that link to `noteId` (or, with `kind` "user", mention `noteId`'s id as a user), as far as `userId` may see them. Never names a note the user cannot read. */
async function visible(db: Db, userId: string, rows: { id: string; title: string; at: Date }[]) {
  const out: { id: string; title: string; updated_at: string }[] = [];
  for (const r of rows) {
    const a = await noteAccess(db, userId, r.id);
    if (a && !a.trashed) out.push({ id: r.id, title: r.title, updated_at: r.at.toISOString() });
  }
  return out;
}

export async function backlinksOf(db: Db, userId: string, noteId: string) {
  const rows = await db.select({ id: noteNodes.id, title: noteNodes.title, at: noteNodes.updatedAt }).from(noteRefs)
    .innerJoin(noteNodes, eq(noteNodes.id, noteRefs.fromNote))
    .where(and(eq(noteRefs.kind, "note"), eq(noteRefs.target, noteId))).orderBy(desc(noteNodes.updatedAt)).limit(LIMIT);
  return (await visible(db, userId, rows.filter((r) => r.id !== noteId))).map(({ id, title }) => ({ id, title }));
}

const uuidOnly = z.object({ id: z.string().uuid() });

export function noteRefRoutes(app: FastifyInstance, o: { db: Db; authenticate: any }) {
  const { db } = o;

  /**
   * Done or not, of the tasks this note was made from (D-058): the one thing a reader of the note learns about a task without access to its
   * list. Only tasks the note itself names, never a lookup by id; no title, date or list.
   */
  app.get("/notes/nodes/:id/tasks", { preHandler: o.authenticate }, async (req) => {
    const { id } = uuidOnly.parse(req.params);
    const a = need(await noteAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    if (a.kind !== "note" || a.trashed) throw new ApiError(409, "not_a_note");
    const ids = (await db.select({ t: noteRefs.target }).from(noteRefs).where(and(eq(noteRefs.fromNote, id), eq(noteRefs.kind, "task")))).map((r) => r.t);
    if (!ids.length) return [];
    // a reference counts only when someone who is a member of the task's list now put it into this note: an editor who writes a
    // foreign task id into the document learns nothing
    const rows = await db.select({ id: tasks.id, done: tasks.completedAt, gone: tasks.deletedAt }).from(tasks).where(and(inArray(tasks.id, ids), sql`exists (
      select 1 from ${noteTaskLinks} l join ${listMembers} m on m.list_id = ${tasks.listId} and m.user_id = l.added_by and m.deleted_at is null
      where l.note_id = ${id} and l.task_id = ${tasks.id})`));
    return rows.map((r) => ({ task_id: r.id, done: r.done !== null, deleted: r.gone !== null }));
  });
  /** Notes that mention the caller, newest edit first. */
  app.get("/notes/mentions", { preHandler: o.authenticate }, async (req) => {
    const rows = await db.select({ id: noteNodes.id, title: noteNodes.title, at: noteDocs.updatedAt }).from(noteRefs)
      .innerJoin(noteNodes, eq(noteNodes.id, noteRefs.fromNote)).innerJoin(noteDocs, eq(noteDocs.noteId, noteRefs.fromNote))
      .where(and(eq(noteRefs.kind, "user"), eq(noteRefs.target, req.auth.userId))).orderBy(desc(noteDocs.updatedAt)).limit(LIMIT);
    return visible(db, req.auth.userId, rows);
  });
}
