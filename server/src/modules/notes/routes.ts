import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteCollections, noteMembers, noteNodes } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { collectionAccess, noteAccess } from "./access.js";

const id = z.string().uuid();
const name = z.string().trim().min(1).max(200);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const icon = z.string().regex(/^[a-z0-9-]{1,40}$/);
const position = z.number().finite();

/** Ids of a node and everything below it (live or not), for delete, restore and the move cycle check. */
const subtree = (nodeId: string) => sql`with recursive t(id) as (
  select id from note_nodes where id = ${nodeId}
  union all select n.id from note_nodes n join t on n.parent_id = t.id) select id from t`;

export function noteRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  // other tabs and devices of the same user get the hint, the writer already knows (stage 1: owner only)
  const changed = (req: any) => void o.notifier.afterWrite({ users: [req.auth.userId], origin: req.auth.deviceId }).catch(() => {});
  const nextPos = async (tx: Pick<Db, "execute">, table: "note_nodes" | "note_collections", where: ReturnType<typeof sql>) =>
    Number(((await tx.execute(sql`select coalesce(max(position), 0) + 1 as p from ${sql.identifier(table)} where ${where} and deleted_at is null`)).rows[0] as { p: string }).p);

  app.get("/notes/tree", pre, async (req) => {
    const collections = await db.select({ id: noteCollections.id, name: noteCollections.name, color: noteCollections.color, icon: noteCollections.icon, position: noteCollections.position, role: noteMembers.role })
      .from(noteCollections).innerJoin(noteMembers, eq(noteMembers.collectionId, noteCollections.id))
      .where(and(eq(noteMembers.userId, req.auth.userId), isNull(noteCollections.deletedAt))).orderBy(noteCollections.position);
    const ids = collections.map((c) => c.id);
    const nodes = ids.length ? await db.select({ id: noteNodes.id, collection_id: noteNodes.collectionId, parent_id: noteNodes.parentId, kind: noteNodes.kind, name: noteNodes.name, icon: noteNodes.icon, position: noteNodes.position, updated_at: noteNodes.updatedAt })
      .from(noteNodes).where(and(inArray(noteNodes.collectionId, ids), isNull(noteNodes.deletedAt))).orderBy(noteNodes.position) : [];
    return { collections, nodes };
  });

  app.post("/notes/collections", pre, async (req, reply) => {
    const b = z.object({ name, color: color.optional(), icon: icon.optional() }).parse(req.body);
    const cid = randomUUID();
    await db.transaction(async (tx) => {
      const pos = await nextPos(tx, "note_collections", sql`id in (select collection_id from note_members where user_id = ${req.auth.userId})`);
      await tx.insert(noteCollections).values({ id: cid, ownerId: req.auth.userId, name: b.name, color: b.color, icon: b.icon, position: pos });
      await tx.insert(noteMembers).values({ collectionId: cid, userId: req.auth.userId, role: "owner" }); // new collections are private (D-060)
    });
    changed(req);
    return reply.code(201).send({ id: cid });
  });

  app.patch("/notes/collections/:id", pre, async (req, reply) => {
    const { id: cid } = z.object({ id }).parse(req.params);
    const b = z.object({ name: name.optional(), color: color.optional(), icon: icon.optional(), position: position.optional() }).parse(req.body);
    await collectionAccess(db, req.auth.userId, cid, { owner: true });
    await db.update(noteCollections).set({ ...b, updatedAt: new Date() }).where(eq(noteCollections.id, cid));
    changed(req);
    return reply.code(204).send();
  });

  app.delete("/notes/collections/:id", pre, async (req, reply) => {
    const { id: cid } = z.object({ id }).parse(req.params);
    await collectionAccess(db, req.auth.userId, cid, { owner: true });
    const now = new Date();
    await db.transaction(async (tx) => { // one timestamp for all, so restore brings back exactly what this delete took
      await tx.update(noteNodes).set({ deletedAt: now }).where(and(eq(noteNodes.collectionId, cid), isNull(noteNodes.deletedAt)));
      await tx.update(noteCollections).set({ deletedAt: now }).where(eq(noteCollections.id, cid));
    });
    changed(req);
    return reply.code(204).send();
  });

  app.post("/notes/nodes", pre, async (req, reply) => {
    const b = z.object({ collection_id: id, parent_id: id.nullable().optional(), kind: z.enum(["folder", "note"]), name: name.default("Nová poznámka"), icon: icon.optional() }).parse(req.body);
    await collectionAccess(db, req.auth.userId, b.collection_id, { write: true });
    if (b.parent_id) {
      const p = await noteAccess(db, req.auth.userId, b.parent_id, { write: true });
      if (p.node.collectionId !== b.collection_id || p.node.kind !== "folder") throw new ApiError(400, "bad_parent");
    }
    const nid = randomUUID();
    await db.transaction(async (tx) => {
      const pos = await nextPos(tx, "note_nodes", sql`collection_id = ${b.collection_id} and parent_id is not distinct from ${b.parent_id ?? null}`);
      await tx.insert(noteNodes).values({ id: nid, collectionId: b.collection_id, parentId: b.parent_id ?? null, kind: b.kind, name: b.name, icon: b.icon, position: pos });
    });
    changed(req);
    return reply.code(201).send({ id: nid });
  });

  // rename, icon, reorder and move (also into another collection the caller may write to)
  app.patch("/notes/nodes/:id", pre, async (req, reply) => {
    const { id: nid } = z.object({ id }).parse(req.params);
    const b = z.object({ name: name.optional(), icon: icon.nullable().optional(), position: position.optional(), parent_id: id.nullable().optional(), collection_id: id.optional() }).parse(req.body);
    const { node } = await noteAccess(db, req.auth.userId, nid, { write: true });
    const set: Partial<typeof noteNodes.$inferInsert> = { updatedAt: new Date() };
    if (b.name !== undefined) set.name = b.name;
    if (b.icon !== undefined) set.icon = b.icon;
    if (b.position !== undefined) set.position = b.position;
    const moving = b.parent_id !== undefined || b.collection_id !== undefined;
    await db.transaction(async (tx) => {
      if (moving) {
        const cid = b.collection_id ?? node.collectionId;
        const parent = b.parent_id === undefined ? (cid === node.collectionId ? node.parentId : null) : b.parent_id;
        if (cid !== node.collectionId) await collectionAccess(tx, req.auth.userId, cid, { write: true });
        if (parent) {
          const p = await noteAccess(tx, req.auth.userId, parent, { write: true });
          if (p.node.collectionId !== cid || p.node.kind !== "folder") throw new ApiError(400, "bad_parent");
          const below = (await tx.execute(subtree(nid))).rows as { id: string }[];
          if (below.some((r) => r.id === parent)) throw new ApiError(400, "cycle"); // a folder cannot go into itself
        }
        set.parentId = parent; set.collectionId = cid;
        if (b.position === undefined) set.position = await nextPos(tx, "note_nodes", sql`collection_id = ${cid} and parent_id is not distinct from ${parent}`);
        if (cid !== node.collectionId) await tx.update(noteNodes).set({ collectionId: cid }).where(sql`id in (${subtree(nid)})`);
      }
      await tx.update(noteNodes).set(set).where(eq(noteNodes.id, nid));
    });
    changed(req);
    return reply.code(204).send();
  });

  app.delete("/notes/nodes/:id", pre, async (req, reply) => {
    const { id: nid } = z.object({ id }).parse(req.params);
    await noteAccess(db, req.auth.userId, nid, { write: true });
    await db.update(noteNodes).set({ deletedAt: new Date() }).where(and(sql`id in (${subtree(nid)})`, isNull(noteNodes.deletedAt)));
    changed(req);
    return reply.code(204).send();
  });

  // the trash lists what the user deleted, not what went with it: top-level deleted items only
  app.get("/notes/trash", pre, async (req) => {
    const r = await db.execute(sql`
      select 'collection' as kind, c.id, c.name, null::text as where_, c.deleted_at from note_collections c
        join note_members m on m.collection_id = c.id and m.user_id = ${req.auth.userId}
        where c.deleted_at is not null
      union all
      select n.kind, n.id, n.name, c.name as where_, n.deleted_at from note_nodes n
        join note_collections c on c.id = n.collection_id
        join note_members m on m.collection_id = c.id and m.user_id = ${req.auth.userId}
        left join note_nodes p on p.id = n.parent_id
        where n.deleted_at is not null and c.deleted_at is null and (p.id is null or p.deleted_at is null)
      order by deleted_at desc`);
    return r.rows;
  });

  app.post("/notes/trash/:kind/:id/restore", pre, async (req, reply) => {
    const { kind, id: rid } = z.object({ kind: z.enum(["collection", "node"]), id }).parse(req.params);
    await db.transaction(async (tx) => {
      if (kind === "collection") {
        await collectionAccess(tx, req.auth.userId, rid, { owner: true, deleted: true });
        const [c] = await tx.select({ d: noteCollections.deletedAt }).from(noteCollections).where(eq(noteCollections.id, rid));
        if (!c?.d) throw new ApiError(404, "not_found");
        await tx.update(noteNodes).set({ deletedAt: null }).where(and(eq(noteNodes.collectionId, rid), eq(noteNodes.deletedAt, c.d)));
        await tx.update(noteCollections).set({ deletedAt: null }).where(eq(noteCollections.id, rid));
        return;
      }
      const { node } = await noteAccess(tx, req.auth.userId, rid, { write: true, deleted: true });
      if (!node.deletedAt) throw new ApiError(404, "not_found");
      const [c] = await tx.select({ d: noteCollections.deletedAt }).from(noteCollections).where(eq(noteCollections.id, node.collectionId));
      if (c?.d) throw new ApiError(409, "collection_deleted", "restore the collection first");
      let parent = node.parentId;
      if (parent) { // the folder it lived in may have been deleted since: then it returns to the top of its collection
        const [p] = await tx.select({ d: noteNodes.deletedAt }).from(noteNodes).where(eq(noteNodes.id, parent));
        if (!p || p.d) parent = null;
      }
      await tx.update(noteNodes).set({ deletedAt: null }).where(and(sql`id in (${subtree(rid)})`, eq(noteNodes.deletedAt, node.deletedAt)));
      if (parent !== node.parentId) await tx.update(noteNodes).set({ parentId: parent }).where(eq(noteNodes.id, rid));
    });
    changed(req);
    return reply.code(204).send();
  });

  // prefix search on words, accent-insensitive (Postgres has no Czech stemmer): "plan vyd" finds "Plán vydání"
  app.get("/notes/search", pre, async (req) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(100) }).parse(req.query);
    const words = [...new Set(q.normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 8);
    if (!words.length) return [];
    const tsq = words.map((w) => `${w}:*`).join(" & ");
    const r = await db.execute(sql`
      select n.id, n.name, n.collection_id, n.parent_id, c.name as collection_name, d.text,
        ts_rank(to_tsvector('simple', unaccent(n.name || ' ' || coalesce(d.text, ''))), to_tsquery('simple', unaccent(${tsq}))) as rank
      from note_nodes n
        join note_collections c on c.id = n.collection_id and c.deleted_at is null
        join note_members m on m.collection_id = c.id and m.user_id = ${req.auth.userId}
        left join note_docs d on d.node_id = n.id
      where n.kind = 'note' and n.deleted_at is null
        and to_tsvector('simple', unaccent(n.name || ' ' || coalesce(d.text, ''))) @@ to_tsquery('simple', unaccent(${tsq}))
      order by rank desc, n.updated_at desc limit 20`);
    const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(); // same length for Latin text, so offsets carry over
    const wf = words.map(fold);
    return (r.rows as { id: string; name: string; collection_id: string; parent_id: string | null; collection_name: string; text: string | null }[]).map((n) => {
      const text = n.text ?? "";
      const f = fold(text);
      const at = text.length === f.length ? Math.min(...wf.map((w) => (f.indexOf(w) < 0 ? Infinity : f.indexOf(w)))) : Infinity;
      const snippet = text ? (at === Infinity ? text.slice(0, 140) : `${at > 40 ? "…" : ""}${text.slice(Math.max(0, at - 40), at + 100)}`).replace(/\s+/g, " ") : "";
      return { id: n.id, name: n.name, collection_id: n.collection_id, parent_id: n.parent_id, collection_name: n.collection_name, snippet };
    });
  });
}
