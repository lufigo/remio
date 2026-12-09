import { eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteCollections, noteDocs, noteMembers, noteNodes, noteProperties, PROPERTY_TYPES, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { collectionAccess, need, noteAccess } from "./access.js";
import { backlinksOf } from "./refs.js";

export const MAX_DEFS = 50;
const MAX_VALUE = 2000, MAX_MULTI = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Def = { id: string; type: (typeof PROPERTY_TYPES)[number]; options: string[] };

/**
 * The values of a note's properties as the server keeps them: only keys that are definitions of the collection, each checked against
 * its type (the browser is not trusted, the Yjs map takes anything). null stands for "present, empty".
 */
export function cleanProps(defs: Def[], raw: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const d of defs) {
    if (!(d.id in raw)) continue;
    const v = raw[d.id];
    if (v === null || v === undefined || v === "") { out[d.id] = null; continue; }
    const str = typeof v === "string" && v.length <= MAX_VALUE;
    if ((d.type === "text" || d.type === "url") && str) out[d.id] = v;
    else if (d.type === "number" && typeof v === "number" && Number.isFinite(v)) out[d.id] = v;
    else if (d.type === "date" && str && /^\d{4}-\d{2}-\d{2}$/.test(v as string)) out[d.id] = v;
    else if (d.type === "checkbox" && typeof v === "boolean") out[d.id] = v;
    else if (d.type === "select" && str && d.options.includes(v as string)) out[d.id] = v;
    else if (d.type === "multi" && Array.isArray(v) && v.length <= MAX_MULTI && v.every((x) => typeof x === "string" && d.options.includes(x))) out[d.id] = [...new Set(v as string[])];
    else if ((d.type === "user" || d.type === "note") && str && UUID.test(v as string)) out[d.id] = v;
    else out[d.id] = null; // wrong shape: keep the property, drop the value
  }
  return out;
}

const uuid = z.string().uuid();
const options = z.array(z.string().trim().min(1).max(100)).max(50).refine((a) => new Set(a.map((x) => x.toLowerCase())).size === a.length, "duplicate options");
const defName = z.string().trim().min(1).max(100);
const position = z.string().min(1).max(100);
const newDef = z.strictObject({ id: uuid, name: defName, type: z.enum(PROPERTY_TYPES), options: options.optional(), position });
const patchDef = z.strictObject({ name: defName, options, position }).partial();

/** Property definitions of a collection and the info panel of a note (D-062). */
export function notePropertyRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };

  async function write<T>(collectionId: string, work: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<T>) {
    const r = await db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(3)`); return work(tx); });
    const m = await db.select({ u: noteMembers.userId }).from(noteMembers).where(eq(noteMembers.collectionId, collectionId));
    o.notifier.notesChanged(m.map((x) => x.u));
    return r;
  }
  const out = (d: typeof noteProperties.$inferSelect, used?: number) => ({ id: d.id, name: d.name, type: d.type, options: d.options, position: d.position, ...(used === undefined ? {} : { used }) });

  app.get("/notes/collections/:id/properties", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    need(await collectionAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    const defs = await db.select().from(noteProperties).where(eq(noteProperties.collectionId, id)).orderBy(noteProperties.position, noteProperties.createdAt);
    const { rows } = await db.execute(sql`
      select k as id, count(*)::int as n from note_docs d join note_nodes n on n.id = d.note_id, jsonb_object_keys(d.props) k
      where n.collection_id = ${id} and n.deleted_at is null and d.props -> k <> 'null'::jsonb group by k`);
    const used = new Map((rows as { id: string; n: number }[]).map((r) => [r.id, r.n]));
    return defs.map((d) => out(d, used.get(d.id) ?? 0));
  });

  app.post("/notes/collections/:id/properties", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = newDef.parse(req.body);
    await write(id, async (tx) => {
      const c = need(await collectionAccess(tx, req.auth.userId, id), "owner", "editor");
      if (c.trashed) throw new ApiError(409, "trashed");
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from note_properties where collection_id = ${id}`)).rows as [{ n: number }];
      if (n >= MAX_DEFS) throw new ApiError(409, "limit");
      const isChoice = b.type === "select" || b.type === "multi";
      const made = await tx.insert(noteProperties).values({ id: b.id, collectionId: id, name: b.name, type: b.type, options: isChoice ? (b.options ?? []) : [], position: b.position }).onConflictDoNothing().returning();
      if (!made.length) throw new ApiError(409, "conflict");
    });
    return reply.code(201).send();
  });

  async function defOf(tx: Pick<Db, "select">, id: string) {
    const [d] = await tx.select().from(noteProperties).where(eq(noteProperties.id, id));
    return d;
  }

  app.patch("/notes/properties/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = patchDef.parse(req.body);
    const d = await defOf(db, id);
    if (!d) throw new ApiError(404, "not_found");
    await write(d.collectionId, async (tx) => {
      need(await collectionAccess(tx, req.auth.userId, d.collectionId), "owner", "editor");
      if (b.options && d.type !== "select" && d.type !== "multi") throw new ApiError(422, "no_options");
      try {
        await tx.update(noteProperties).set({ name: b.name, options: b.options, position: b.position }).where(eq(noteProperties.id, id));
      } catch (e) { if ((e as { cause?: { code?: string } }).cause?.code === "23505") throw new ApiError(409, "conflict"); throw e; }
    });
    return reply.code(204).send();
  });

  // values stay behind in the documents under the old id; nothing reads them once the definition is gone
  app.delete("/notes/properties/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const d = await defOf(db, id);
    if (!d) throw new ApiError(404, "not_found");
    await write(d.collectionId, async (tx) => {
      need(await collectionAccess(tx, req.auth.userId, d.collectionId), "owner", "editor");
      await tx.delete(noteProperties).where(eq(noteProperties.id, id));
    });
    return reply.code(204).send();
  });

  /** Everything the header panel shows besides the live values: facts about the note and the definitions it may see. */
  app.get("/notes/nodes/:id/info", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const a = need(await noteAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    if (a.kind !== "note") throw new ApiError(409, "not_a_note");
    const [n] = await db.select({ node: noteNodes, by: users.displayName }).from(noteNodes).innerJoin(users, eq(users.id, noteNodes.createdBy)).where(eq(noteNodes.id, id));
    const [d] = await db.select({ text: noteDocs.text, props: noteDocs.props, at: noteDocs.updatedAt }).from(noteDocs).where(eq(noteDocs.noteId, id));
    const member = a.memberRole !== null;
    let defs = await db.select().from(noteProperties).where(eq(noteProperties.collectionId, a.collectionId)).orderBy(noteProperties.position, noteProperties.createdAt);
    if (!member) defs = defs.filter((x) => d && x.id in d.props); // a sharee sees the properties this note has, not the whole set of the collection
    let path: string[] | null = null;
    if (member) {
      const above = a.path.slice(1);
      const rows = above.length ? await db.select({ id: noteNodes.id, title: noteNodes.title }).from(noteNodes).where(inArray(noteNodes.id, above)) : [];
      const t = new Map(rows.map((r) => [r.id, r.title]));
      const [c] = await db.select({ name: noteCollections.name }).from(noteCollections).where(eq(noteCollections.id, a.collectionId));
      path = [c!.name, ...a.path.slice(1).reverse().map((x) => t.get(x) ?? "")];
    }
    const text = d?.text ?? "";
    return {
      created_at: n!.node.createdAt.toISOString(),
      updated_at: new Date(Math.max(n!.node.updatedAt.getTime(), d?.at.getTime() ?? 0)).toISOString(),
      created_by: n!.by, path, words: text.split(/\s+/).filter(Boolean).length,
      properties: defs.map((x) => out(x)), backlinks: await backlinksOf(db, req.auth.userId, id),
    };
  });
}
