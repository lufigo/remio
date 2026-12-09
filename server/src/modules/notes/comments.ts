import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteComments, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { need, noteAccess } from "./access.js";

const MAX_PER_NOTE = 500;
const uuid = z.string().uuid();
const pos = z.string().min(1).max(300).regex(/^[A-Za-z0-9+/=_-]+$/); // base64 of a Yjs relative position
const create = z.strictObject({
  id: uuid, parent_id: uuid.optional(), body: z.string().trim().min(1).max(4000),
  quote: z.string().max(300).optional(), anchor: z.strictObject({ from: pos, to: pos }).optional(),
});

/** Comments on a note (D-062). Anyone who may read the note may comment; the text stays read-only for a reader. */
export function noteCommentRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  async function noteOf(userId: string, id: string) {
    const a = need(await noteAccess(db, userId, id), "owner", "editor", "viewer");
    if (a.kind !== "note") throw new ApiError(409, "not_a_note");
    if (a.trashed) throw new ApiError(409, "trashed");
    return a;
  }
  /** Everyone who can open the note: the collection's members and the shares on the note or a folder above it. */
  async function readers(noteId: string) {
    const { rows } = await db.execute(sql`
      with recursive chain as (select id, parent_id, collection_id from note_nodes where id = ${noteId}
        union all select p.id, p.parent_id, p.collection_id from note_nodes p join chain on p.id = chain.parent_id)
      select user_id from note_members where collection_id = (select collection_id from chain limit 1)
      union select user_id from note_shares where note_id in (select id from chain)`);
    return (rows as { user_id: string }[]).map((r) => r.user_id);
  }
  const ping = async (noteId: string) => o.notifier.notesChanged(await readers(noteId));
  const commentOf = async (id: string) => (await db.select().from(noteComments).where(eq(noteComments.id, id)))[0];

  app.get("/notes/nodes/:id/comments", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await noteOf(req.auth.userId, id);
    const rows = await db.select({ c: noteComments, by: users.displayName }).from(noteComments).leftJoin(users, eq(users.id, noteComments.authorId))
      .where(eq(noteComments.noteId, id)).orderBy(asc(noteComments.createdAt)).limit(MAX_PER_NOTE);
    return rows.map(({ c, by }) => ({
      id: c.id, parent_id: c.parentId, author_id: c.authorId, author: by, body: c.body, quote: c.quote, anchor: c.anchor,
      created_at: c.createdAt.toISOString(), resolved_at: c.resolvedAt?.toISOString() ?? null,
    }));
  });

  app.post("/notes/nodes/:id/comments", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = create.parse(req.body);
    await noteOf(req.auth.userId, id);
    if (b.parent_id) {
      const parent = await commentOf(b.parent_id);
      if (!parent || parent.noteId !== id) throw new ApiError(404, "not_found");
      if (parent.parentId) throw new ApiError(422, "reply_to_reply"); // threads are one level deep
      if (b.anchor || b.quote) throw new ApiError(422, "anchor_on_reply");
    }
    const [{ n }] = (await db.execute(sql`select count(*)::int as n from note_comments where note_id = ${id}`)).rows as [{ n: number }];
    if (n >= MAX_PER_NOTE) throw new ApiError(409, "limit");
    const made = await db.insert(noteComments).values({ id: b.id, noteId: id, parentId: b.parent_id ?? null, authorId: req.auth.userId, body: b.body, quote: b.quote ?? "", anchor: b.anchor ?? null }).onConflictDoNothing().returning({ id: noteComments.id });
    if (!made.length) throw new ApiError(409, "conflict");
    await ping(id);
    return reply.code(201).send();
  });

  /** Resolve or reopen a thread: its author and the editors of the note. */
  app.patch("/notes/comments/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { resolved } = z.strictObject({ resolved: z.boolean() }).parse(req.body);
    const c = await commentOf(id);
    if (!c) throw new ApiError(404, "not_found");
    const a = await noteOf(req.auth.userId, c.noteId);
    if (c.parentId) throw new ApiError(422, "not_a_thread");
    if (c.authorId !== req.auth.userId && a.role === "viewer") throw new ApiError(403, "forbidden");
    await db.update(noteComments).set({ resolvedAt: resolved ? new Date() : null }).where(eq(noteComments.id, id));
    await ping(c.noteId);
    return reply.code(204).send();
  });

  /** Own comments; the owner of the collection may remove any. A thread takes its replies with it. */
  app.delete("/notes/comments/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const c = await commentOf(id);
    if (!c) throw new ApiError(404, "not_found");
    const a = await noteOf(req.auth.userId, c.noteId);
    if (c.authorId !== req.auth.userId && a.memberRole !== "owner") throw new ApiError(403, "forbidden");
    await db.delete(noteComments).where(eq(noteComments.id, id));
    await ping(c.noteId);
    return reply.code(204).send();
  });
}
