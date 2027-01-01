import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { embedsEnabled } from "./links.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteCollections, noteDocs, noteMembers, noteNodes, noteShares, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import type { LiveAccess } from "./ws.js";
import { collectionAccess, need, needMember, noteAccess, type Exec, revokeLinksAfterMove } from "./access.js";

const uuid = z.string().uuid();
const meta = {
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
  icon: z.string().regex(/^[a-z0-9-]{1,64}$/).nullable(), // Tabler name (D-046)
  position: z.string().min(1).max(100),
};
const collectionFields = { name: z.string().trim().min(1).max(200), ...meta };
const nodeFields = { title: z.string().max(500), icon: meta.icon, color: meta.color, position: meta.position };

const newCollection = z.strictObject({ id: uuid, ...collectionFields, color: meta.color.optional(), icon: meta.icon.optional() });
const collectionPatch = z.strictObject(collectionFields).partial();
const newNode = z.strictObject({
  id: uuid, collection_id: uuid, parent_id: uuid.nullable().default(null), kind: z.enum(["folder", "note"]),
  ...nodeFields, icon: meta.icon.optional(), color: meta.color.optional(),
});
const nodePatch = z.strictObject({ ...nodeFields, parent_id: uuid.nullable(), collection_id: uuid, template: z.boolean() }).partial();
const byId = z.object({ id: uuid });

const nodeOut = (n: typeof noteNodes.$inferSelect) => ({
  id: n.id, collection_id: n.collectionId, parent_id: n.parentId, kind: n.kind, title: n.title, icon: n.icon, color: n.color,
  position: n.position, template: n.isTemplate, updated_at: n.updatedAt.toISOString(),
});

/** Characters of note text in the tree (D-076): two lines in a list, also on a wide iPad column. */
const PREVIEW = 160;

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A short piece of the text around the first word that matches, as plain text (the client highlights nothing). */
export function snippet(text: string, words: string[]) {
  const flat = text.replace(/\s+/g, " ");
  const hay = fold(flat); // folding only drops combining marks, so offsets stay aligned for precomposed letters
  const at = Math.min(...words.map((w) => { const i = hay.indexOf(fold(w)); return i < 0 ? Infinity : i; }));
  if (!Number.isFinite(at) || flat.length !== hay.length) return flat.slice(0, 120);
  const from = Math.max(0, at - 40);
  return `${from > 0 ? "…" : ""}${flat.slice(from, from + 120)}${from + 120 < flat.length ? "…" : ""}`;
}

/** Notes shared with the user one by one (not through a collection) that are not in the trash. Only the note itself is revealed. */
export async function sharedNotesOf(db: Db, userId: string) {
  const rows = await db.select({ n: noteNodes, role: noteShares.role, by: users.displayName }).from(noteShares)
    .innerJoin(noteNodes, eq(noteNodes.id, noteShares.noteId)).innerJoin(users, eq(users.id, noteShares.createdBy))
    .where(eq(noteShares.userId, userId));
  const out: typeof rows = [];
  for (const r of rows) {
    const a = await noteAccess(db, userId, r.n.id);
    if (a && !a.trashed && !a.memberRole) out.push(r); // a member sees it in the tree already
  }
  return out;
}

/** Search words of a query: letters and digits, at most 8, each matched as a prefix. */
export const searchWords = (q: string) => q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];

/**
 * Full text over titles and the plain text of notes. `simple` config + unaccent, words match by prefix (Postgres has no Czech stemmer).
 * shortcut: sequential scan over the user's notes, add a GIN index on a stored tsvector when a tree grows past some thousands of notes
 */
export async function searchNotes(db: Db, userId: string, q: string, limit = 30) {
  const words = searchWords(q);
  if (!words.length) return [];
  const tsq = words.map((w) => `${w}:*`).join(" & ");
  const sharedIds = (await sharedNotesOf(db, userId)).map((r) => r.n.id);
  const { rows } = await db.execute(sql`
    with recursive live as (
      select n.id from note_nodes n
      join note_members m on m.collection_id = n.collection_id and m.user_id = ${userId}
      join note_collections c on c.id = n.collection_id and c.deleted_at is null
      where n.parent_id is null and n.deleted_at is null
      union all
      select n.id from note_nodes n join live l on n.parent_id = l.id where n.deleted_at is null
    ), q as (select to_tsquery('simple', unaccent(${tsq})) as q)
    select n.id, n.title, n.collection_id, d.text,
      to_tsvector('simple', unaccent(n.title)) @@ q.q as in_title
    from note_nodes n
    left join live on live.id = n.id
    left join note_docs d on d.note_id = n.id, q
    where n.kind = 'note' and (live.id is not null or n.id::text in (select jsonb_array_elements_text(${JSON.stringify(sharedIds)}::jsonb)))
      and to_tsvector('simple', unaccent(n.title || ' ' || coalesce(d.text, ''))) @@ q.q
    order by in_title desc, n.updated_at desc limit ${limit}`);
  return (rows as { id: string; title: string; collection_id: string; text: string | null }[])
    .map((r) => ({ id: r.id, title: r.title, collection_id: r.collection_id, snippet: snippet(r.text ?? "", words) }));
}

export function noteRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any; live: LiveAccess }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };

  /** One tree writer at a time, so two concurrent moves cannot build a cycle. Tells members after the commit. */
  async function write(work: (tx: Exec) => Promise<string[]>, revoke: boolean | (() => boolean) = false) {
    const touched = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(3)`);
      return work(tx);
    });
    const members = await db.selectDistinct({ u: noteMembers.userId }).from(noteMembers).where(inArray(noteMembers.collectionId, touched));
    o.notifier.notesChanged(members.map((m) => m.u));
    if (typeof revoke === "function" ? revoke() : revoke) o.live.revalidate(); // open editors of what just went away are disconnected
  }

  /** A place something may be put into: a live collection, optionally a live folder in it, that the user may write. */
  async function checkTarget(tx: Exec, userId: string, collectionId: string, parentId: string | null, moving?: string) {
    const c = need(await collectionAccess(tx, userId, collectionId), "owner", "editor");
    if (c.trashed) throw new ApiError(409, "trashed");
    if (!parentId) return;
    const p = needMember(await noteAccess(tx, userId, parentId), "owner", "editor");
    if (p.collectionId !== collectionId || p.kind !== "folder") throw new ApiError(409, "bad_parent");
    if (p.trashed) throw new ApiError(409, "trashed");
    if (moving && p.path.includes(moving)) throw new ApiError(409, "cycle");
  }

  async function myTree(userId: string) {
    const collections = await db.select({ c: noteCollections, role: noteMembers.role }).from(noteMembers)
      .innerJoin(noteCollections, eq(noteCollections.id, noteMembers.collectionId))
      .where(eq(noteMembers.userId, userId));
    const ids = collections.map((r) => r.c.id);
    const nodes = ids.length ? await db.select().from(noteNodes).where(inArray(noteNodes.collectionId, ids)) : [];
    const all = new Map(nodes.map((n) => [n.id, n]));
    const hidden = (id: string | null): boolean => {
      const n = id ? all.get(id) : undefined;
      return !!n && (n.deletedAt !== null || hidden(n.parentId));
    };
    return { collections, nodes, hidden };
  }
  const collectionOut = ({ c, role }: Awaited<ReturnType<typeof myTree>>["collections"][number]) =>
    ({ id: c.id, name: c.name, color: c.color, icon: c.icon, position: c.position, role });

  const sharedWith = (userId: string) => sharedNotesOf(db, userId);

  /** The start of each note's text on one line and when its content last changed, for note lists with a preview (D-076). */
  async function previews(noteIds: string[]) {
    const out = new Map<string, { preview: string; edited_at: string }>();
    for (let i = 0; i < noteIds.length; i += 1000) {
      const rows = await db.select({
        id: noteDocs.noteId,
        preview: sql<string>`left(btrim(regexp_replace(left(${noteDocs.text}, ${PREVIEW * 4}), ${"\\s+"}, ' ', 'g')), ${PREVIEW})`,
        at: noteDocs.updatedAt,
      }).from(noteDocs).where(inArray(noteDocs.noteId, noteIds.slice(i, i + 1000)));
      for (const r of rows) out.set(r.id, { preview: r.preview, edited_at: r.at.toISOString() });
    }
    return out;
  }
  const withPreview = (p: Awaited<ReturnType<typeof previews>>, id: string, kind: string) =>
    kind === "note" ? { preview: p.get(id)?.preview ?? "", edited_at: p.get(id)?.edited_at ?? null } : {};

  app.get("/notes/tree", pre, async (req) => {
    const { collections, nodes, hidden } = await myTree(req.auth.userId);
    const live = new Set(collections.filter((r) => !r.c.deletedAt).map((r) => r.c.id));
    const visible = nodes.filter((n) => live.has(n.collectionId) && !hidden(n.id));
    const shared = await sharedWith(req.auth.userId);
    const p = await previews([...visible.filter((n) => n.kind === "note").map((n) => n.id), ...shared.map((r) => r.n.id)]);
    return {
      collections: collections.filter((r) => live.has(r.c.id)).map(collectionOut),
      nodes: visible.map((n) => ({ ...nodeOut(n), ...withPreview(p, n.id, n.kind) })),
      embeds: await embedsEnabled(db),
      import_undo: true, // imports may replace notes and be taken back (D-122)
      shared: shared.map((r) => ({ id: r.n.id, title: r.n.title, icon: r.n.icon, role: r.role, shared_by: r.by, updated_at: r.n.updatedAt.toISOString(), ...withPreview(p, r.n.id, "note") })),
    };
  });

  app.get("/notes/search", pre, async (req) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(200) }).parse(req.query);
    return searchNotes(db, req.auth.userId, q);
  });

  // what can be restored: only what was deleted itself and is not buried under another deleted thing
  app.get("/notes/trash", pre, async (req) => {
    const { collections, nodes, hidden } = await myTree(req.auth.userId);
    const writable = new Map(collections.filter((r) => r.role !== "viewer").map((r) => [r.c.id, r]));
    return {
      collections: [...writable.values()].filter((r) => r.role === "owner" && r.c.deletedAt)
        .map((r) => ({ ...collectionOut(r), deleted_at: r.c.deletedAt!.toISOString() })),
      nodes: nodes.filter((n) => n.deletedAt && !hidden(n.parentId) && writable.get(n.collectionId)?.c.deletedAt === null)
        .map((n) => ({ ...nodeOut(n), deleted_at: n.deletedAt!.toISOString() })),
    };
  });

  app.post("/notes/collections", pre, async (req, reply) => {
    const b = newCollection.parse(req.body);
    await write(async (tx) => {
      const made = await tx.insert(noteCollections).values({ ...b, ownerId: req.auth.userId }).onConflictDoNothing().returning();
      if (!made.length) throw new ApiError(409, "conflict");
      await tx.insert(noteMembers).values({ collectionId: b.id, userId: req.auth.userId, role: "owner" });
      return [b.id];
    });
    return reply.code(201).send();
  });

  const onCollection = (req: FastifyRequest, change: (tx: Exec, id: string, trashed: boolean) => Promise<unknown>, revoke = false) => {
    const { id } = byId.parse(req.params);
    return write(async (tx) => {
      const c = need(await collectionAccess(tx, req.auth.userId, id), "owner");
      await change(tx, id, c.trashed);
      return [id];
    }, revoke);
  };
  const setCollection = (tx: Exec, id: string, set: Partial<typeof noteCollections.$inferInsert>) =>
    tx.update(noteCollections).set({ ...set, updatedAt: new Date() }).where(eq(noteCollections.id, id));

  app.patch("/notes/collections/:id", pre, async (req, reply) => {
    const b = collectionPatch.parse(req.body);
    await onCollection(req, async (tx, id, trashed) => {
      if (trashed) throw new ApiError(409, "trashed");
      await setCollection(tx, id, b);
    });
    return reply.code(204).send();
  });
  // repeating a delete keeps the first date, so it never extends the 30 days
  app.delete("/notes/collections/:id", pre, async (req, reply) => {
    await onCollection(req, async (tx, id, trashed) => { if (!trashed) await setCollection(tx, id, { deletedAt: new Date() }); }, true);
    return reply.code(204).send();
  });
  app.post("/notes/collections/:id/restore", pre, async (req, reply) => {
    await onCollection(req, (tx, id) => setCollection(tx, id, { deletedAt: null }));
    return reply.code(204).send();
  });

  app.post("/notes/nodes", pre, async (req, reply) => {
    const b = newNode.parse(req.body);
    await write(async (tx) => {
      await checkTarget(tx, req.auth.userId, b.collection_id, b.parent_id);
      const made = await tx.insert(noteNodes).values({
        id: b.id, collectionId: b.collection_id, parentId: b.parent_id, kind: b.kind, title: b.title, icon: b.icon, color: b.color,
        position: b.position, createdBy: req.auth.userId,
      }).onConflictDoNothing().returning();
      if (!made.length) throw new ApiError(409, "conflict");
      return [b.collection_id];
    });
    return reply.code(201).send();
  });

  app.patch("/notes/nodes/:id", pre, async (req, reply) => {
    const { id } = byId.parse(req.params);
    const b = nodePatch.parse(req.body);
    let moved = false;
    await write(async (tx) => {
      const n = needMember(await noteAccess(tx, req.auth.userId, id), "owner", "editor");
      if (n.trashed) throw new ApiError(409, "trashed");
      if (b.template !== undefined && n.kind !== "note") throw new ApiError(422, "not_a_note");
      const collectionId = b.collection_id ?? n.collectionId;
      moved = collectionId !== n.collectionId;
      // taking something out of a collection takes it away from its members: the owner's call
      if (moved) needMember(n, "owner");
      // moving to another collection without naming a folder lands at its top
      const parentId = b.parent_id !== undefined ? b.parent_id : moved ? null : n.parentId;
      if (moved || parentId !== n.parentId) await checkTarget(tx, req.auth.userId, collectionId, parentId, id);
      await tx.update(noteNodes)
        .set({ title: b.title, icon: b.icon, color: b.color, position: b.position, isTemplate: b.template, parentId, collectionId, updatedAt: new Date() })
        .where(eq(noteNodes.id, id));
      if (moved) {
        await tx.execute(sql`
          with recursive down as (
            select id from note_nodes where parent_id = ${id}
            union all select c.id from note_nodes c join down on c.parent_id = down.id
          )
          update note_nodes set collection_id = ${collectionId} where id in (select id from down)`);
        await revokeLinksAfterMove(tx, id, collectionId);
      }
      return [n.collectionId, collectionId];
    }, () => moved);
    return reply.code(204).send();
  });

  app.delete("/notes/nodes/:id", pre, async (req, reply) => {
    const { id } = byId.parse(req.params);
    await write(async (tx) => {
      const n = needMember(await noteAccess(tx, req.auth.userId, id), "owner", "editor");
      await tx.update(noteNodes).set({ deletedAt: new Date() }).where(and(eq(noteNodes.id, id), isNull(noteNodes.deletedAt)));
      return [n.collectionId];
}, true);
    return reply.code(204).send();
  });

  app.post("/notes/nodes/:id/restore", pre, async (req, reply) => {
    const { id } = byId.parse(req.params);
    await write(async (tx) => {
      const n = needMember(await noteAccess(tx, req.auth.userId, id), "owner", "editor");
      await tx.update(noteNodes).set({ deletedAt: null, updatedAt: new Date() }).where(eq(noteNodes.id, id));
      // still hidden by something above: say so and roll back, that one has to be restored first
      if ((await noteAccess(tx, req.auth.userId, id))!.trashed) throw new ApiError(409, "parent_trashed");
      return [n.collectionId];
    });
    return reply.code(204).send();
  });
}
