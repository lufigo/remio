import { and, eq, exists, inArray, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteCollections, noteDocs, noteMembers, noteNodes, notePropertyCollections, noteProperties, PROPERTY_TYPES, users, type PropOption } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { collectionAccess, need, noteAccess, type Exec } from "./access.js";
import type { LiveAccess } from "./ws.js";
import { backlinksOf } from "./refs.js";

export const MAX_DEFS = 50;
const MAX_VALUE = 2000, MAX_MULTI = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Def = { id: string; type: (typeof PROPERTY_TYPES)[number]; options: PropOption[] };
const has = (d: Def, v: unknown) => d.options.some((o) => o.name === v);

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
    else if (d.type === "select" && str && has(d, v)) out[d.id] = v;
    else if (d.type === "multi" && Array.isArray(v) && v.length <= MAX_MULTI && v.every((x) => typeof x === "string" && has(d, x))) out[d.id] = [...new Set(v as string[])];
    else if ((d.type === "user" || d.type === "note") && str && UUID.test(v as string)) out[d.id] = v;
    else out[d.id] = null; // wrong shape: keep the property, drop the value
  }
  return out;
}


/** The definitions that apply to a collection: its owner's global ones and the ones linked to it (D-063). */
export async function defsFor(db: Exec, collectionId: string) {
  const rows = await db.select({ p: noteProperties }).from(noteProperties).innerJoin(noteCollections, eq(noteCollections.id, collectionId))
    .where(or(and(eq(noteProperties.isGlobal, true), eq(noteProperties.ownerId, noteCollections.ownerId)),
      exists(db.select({ x: sql`1` }).from(notePropertyCollections).where(and(eq(notePropertyCollections.propertyId, noteProperties.id), eq(notePropertyCollections.collectionId, collectionId))))))
    .orderBy(noteProperties.position, noteProperties.createdAt);
  return rows.map((r) => r.p);
}

/** Type changes that keep the values meaningful; anything else would silently lose them. */
export const CONVERT = new Set(["text>url", "url>text", "text>number", "number>text", "text>select", "select>text", "text>multi", "multi>text", "select>multi", "multi>select"]);
export function convertValue(from: string, to: string, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  const s = typeof v === "string" ? v : null;
  switch (`${from}>${to}`) {
    case "text>url": case "url>text": case "text>select": case "select>text": return s;
    case "text>number": { const n = Number(s?.trim().replace(",", ".")); return s?.trim() && Number.isFinite(n) ? n : null; }
    case "number>text": return typeof v === "number" ? String(v) : null;
    case "text>multi": return s ? s.split(",").map((x) => x.trim().slice(0, 100)).filter(Boolean) : null;
    case "multi>text": return Array.isArray(v) ? v.join(", ") : null;
    case "select>multi": return s ? [s] : null;
    case "multi>select": return Array.isArray(v) && v.length ? v[0] : null;
  }
  return null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A default must fit the type; "@today" and "@author" are resolved when a note is made. */
export function okDefault(type: string, options: PropOption[], v: unknown) {
  if (v === null || v === undefined) return true;
  const names = new Set(options.map((o) => o.name));
  switch (type) {
    case "text": case "url": return typeof v === "string" && v.length <= MAX_VALUE;
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "date": return v === "@today" || (typeof v === "string" && DATE.test(v));
    case "checkbox": return typeof v === "boolean";
    case "select": return typeof v === "string" && names.has(v);
    case "multi": return Array.isArray(v) && v.every((x) => typeof x === "string" && names.has(x));
    case "user": return v === "@author";
  }
  return false;
}

const uuid = z.string().uuid();
const option = z.strictObject({ name: z.string().trim().min(1).max(100), color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null), was: z.string().max(100).optional() });
const options = z.array(option).max(50).refine((a) => new Set(a.map((x) => x.name.toLowerCase())).size === a.length, "duplicate options");
const defName = z.string().trim().min(1).max(100);
const position = z.string().min(1).max(100);
const dflt = z.union([z.string().max(MAX_VALUE), z.number(), z.boolean(), z.array(z.string().max(100)).max(MAX_MULTI)]).nullable();
const type = z.enum(PROPERTY_TYPES);
const newDef = z.strictObject({ id: uuid, name: defName, type, options: options.optional(), colored: z.boolean().optional(), is_global: z.boolean().optional(), collections: z.array(uuid).max(200).optional(), default_value: dflt.optional(), position });
const patchDef = z.strictObject({ name: defName, type, options, colored: z.boolean(), is_global: z.boolean(), collections: z.array(uuid).max(200), default_value: dflt, position }).partial();
const isChoice = (t: string) => t === "select" || t === "multi";
const clean = (o: { name: string; color: string | null }[]): PropOption[] => o.map((x) => ({ name: x.name, color: x.color }));

/** Property definitions (D-062, D-063): managed by their owner in the settings, applied to collections; plus the info panel of a note. */
export function notePropertyRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any; live: LiveAccess }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };

  async function write<T>(userId: string, work: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<T>) {
    const r = await db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(3)`); return work(tx); });
    // everyone who sees one of the owner's collections may see a changed definition
    const m = await db.select({ u: noteMembers.userId }).from(noteMembers).innerJoin(noteCollections, eq(noteCollections.id, noteMembers.collectionId)).where(eq(noteCollections.ownerId, userId));
    o.notifier.notesChanged([...new Set([userId, ...m.map((x) => x.u)])]);
    return r;
  }
  const out = (d: typeof noteProperties.$inferSelect, extra: object = {}) => ({ id: d.id, name: d.name, type: d.type, options: d.options, colored: d.colored, is_global: d.isGlobal, default_value: d.defaultValue ?? null, position: d.position, ...extra });
  async function usedIn(collectionIds: string[]) {
    if (!collectionIds.length) return new Map<string, number>();
    const { rows } = await db.execute(sql`
      select k as id, count(*)::int as n from note_docs d join note_nodes n on n.id = d.note_id, jsonb_object_keys(d.props) k
      where n.collection_id in (${sql.join(collectionIds.map((c) => sql`${c}`), sql`, `)}) and n.deleted_at is null and d.props -> k <> 'null'::jsonb group by k`);
    return new Map((rows as { id: string; n: number }[]).map((r) => [r.id, r.n]));
  }
  async function ownedCollections(userId: string) {
    return (await db.select({ id: noteCollections.id, name: noteCollections.name }).from(noteCollections).where(and(eq(noteCollections.ownerId, userId), sql`${noteCollections.deletedAt} is null`)));
  }
  async function defOf(tx: Pick<Db, "select">, id: string) {
    const [d] = await tx.select().from(noteProperties).where(eq(noteProperties.id, id));
    return d;
  }
  /** Collections a definition applies to, for counting and rewriting its values. */
  async function scopeOf(d: typeof noteProperties.$inferSelect) {
    if (d.isGlobal) return (await ownedCollections(d.ownerId)).map((c) => c.id);
    return (await db.select({ c: notePropertyCollections.collectionId }).from(notePropertyCollections).where(eq(notePropertyCollections.propertyId, d.id))).map((r) => r.c);
  }
  /** Rewrites one property in every note that has a value for it, through the live document so open editors follow. */
  async function rewrite(propId: string, collectionIds: string[], fn: (v: unknown) => unknown) {
    if (!collectionIds.length) return;
    const { rows } = await db.execute(sql`select d.note_id as id from note_docs d join note_nodes n on n.id = d.note_id
      where n.collection_id in (${sql.join(collectionIds.map((c) => sql`${c}`), sql`, `)}) and d.props ? ${propId}`);
    for (const r of rows as { id: string }[]) {
      await o.live.edit(r.id, (doc) => {
        const m = doc.getMap("props");
        if (!m.has(propId)) return;
        const cur = m.get(propId), next = fn(cur);
        if (JSON.stringify(next) !== JSON.stringify(cur)) m.set(propId, next ?? null);
      });
    }
  }
  const dupe = (e: unknown) => { if ((e as { cause?: { code?: string } }).cause?.code === "23505") throw new ApiError(409, "conflict"); throw e; };
  async function checkCollections(userId: string, ids: string[]) {
    const mine = new Set((await ownedCollections(userId)).map((c) => c.id));
    if (ids.some((c) => !mine.has(c))) throw new ApiError(422, "bad_collection");
  }

  // the owner's own definitions with the collections they are linked to and how many notes use each
  app.get("/notes/properties", pre, async (req) => {
    const mine = await ownedCollections(req.auth.userId);
    const defs = await db.select().from(noteProperties).where(eq(noteProperties.ownerId, req.auth.userId)).orderBy(noteProperties.position, noteProperties.createdAt);
    const links = defs.length ? await db.select().from(notePropertyCollections).where(inArray(notePropertyCollections.propertyId, defs.map((d) => d.id))) : [];
    const used = await usedIn(mine.map((c) => c.id));
    return { collections: mine, properties: defs.map((d) => out(d, { collections: links.filter((l) => l.propertyId === d.id).map((l) => l.collectionId), used: used.get(d.id) ?? 0 })) };
  });

  async function create(userId: string, b: z.infer<typeof newDef>, links: string[]) {
    const [{ n }] = (await db.execute(sql`select count(*)::int as n from note_properties where owner_id = ${userId}`)).rows as [{ n: number }];
    if (n >= MAX_DEFS) throw new ApiError(409, "limit");
    const opts = isChoice(b.type) ? clean(b.options ?? []) : [];
    if (!okDefault(b.type, opts, b.default_value)) throw new ApiError(422, "bad_default");
    await write(userId, async (tx) => {
      const made = await tx.insert(noteProperties).values({ id: b.id, ownerId: userId, name: b.name, type: b.type, options: opts, colored: isChoice(b.type) && !!b.colored, isGlobal: !!b.is_global, defaultValue: b.default_value ?? null, position: b.position }).onConflictDoNothing().returning();
      if (!made.length) throw new ApiError(409, "conflict");
      if (links.length) await tx.insert(notePropertyCollections).values(links.map((c) => ({ propertyId: b.id, collectionId: c })));
    }).catch(dupe);
  }

  app.post("/notes/properties", pre, async (req, reply) => {
    const b = newDef.parse(req.body);
    const links = [...new Set(b.collections ?? [])];
    await checkCollections(req.auth.userId, links);
    await create(req.auth.userId, b, links);
    return reply.code(201).send();
  });

  app.get("/notes/collections/:id/properties", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    need(await collectionAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    const defs = await defsFor(db, id);
    const used = await usedIn([id]);
    return defs.map((d) => out(d, { used: used.get(d.id) ?? 0 }));
  });

  // a new field made from the header of a note: owned by the collection's owner and linked to that collection only
  app.post("/notes/collections/:id/properties", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = newDef.omit({ is_global: true, collections: true }).parse(req.body);
    const c = need(await collectionAccess(db, req.auth.userId, id), "owner", "editor");
    if (c.trashed) throw new ApiError(409, "trashed");
    const [{ owner }] = (await db.select({ owner: noteCollections.ownerId }).from(noteCollections).where(eq(noteCollections.id, id))) as [{ owner: string }];
    await create(owner, b, [id]);
    return reply.code(201).send();
  });

  app.patch("/notes/properties/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = patchDef.parse(req.body);
    const d = await defOf(db, id);
    if (!d || d.ownerId !== req.auth.userId) throw new ApiError(404, "not_found");
    const newType = b.type ?? d.type, typeChanged = newType !== d.type;
    if (typeChanged && !CONVERT.has(`${d.type}>${newType}`)) throw new ApiError(422, "no_convert");
    if (b.options && !isChoice(newType)) throw new ApiError(422, "no_options");
    const scope = await scopeOf(d);
    let opts = d.options;
    let valueFn: ((v: unknown) => unknown) | null = null;
    const renames = new Map<string, string>();
    if (typeChanged) {
      let target: PropOption[] = [];
      if (isChoice(newType)) {
        if (isChoice(d.type)) target = b.options ? clean(b.options) : d.options;
        else if (b.options) target = clean(b.options);
        else { // a text becomes a choice: its distinct values are the options
          const { rows } = scope.length ? await db.execute(sql`select distinct d.props ->> ${id} as v from note_docs d join note_nodes n on n.id = d.note_id
            where n.collection_id in (${sql.join(scope.map((c) => sql`${c}`), sql`, `)}) and d.props ->> ${id} is not null`) : { rows: [] };
          const seen = new Set<string>();
          for (const r of rows as { v: string }[]) for (const x of [].concat(convertValue(d.type, newType, r.v) as never)) { const n = String(x).trim().slice(0, 100); if (n && target.length < 50 && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); target.push({ name: n, color: null }); } }
        }
      }
      opts = target;
      const names = new Set(opts.map((x) => x.name));
      valueFn = (v) => {
        const c = convertValue(d.type, newType, v);
        if (newType === "select") return typeof c === "string" && names.has(c) ? c : null;
        if (newType === "multi") return Array.isArray(c) ? c.filter((x) => names.has(x)) : null;
        return c;
      };
    } else if (b.options) {
      opts = clean(b.options);
      for (const x of b.options) if (x.was && x.was !== x.name && d.options.some((y) => y.name === x.was)) renames.set(x.was, x.name);
      const names = new Set(opts.map((x) => x.name));
      const fix = (x: string) => renames.get(x) ?? x;
      valueFn = (v) => (d.type === "select" ? (typeof v === "string" && names.has(fix(v)) ? fix(v) : null) : Array.isArray(v) ? v.map((x) => fix(String(x))).filter((x) => names.has(x)) : null);
      if (!renames.size && d.options.length === opts.length && d.options.every((x) => names.has(x.name))) valueFn = null; // only colors or order changed
    }
    let dv = b.default_value !== undefined ? b.default_value : typeChanged ? null : d.defaultValue;
    if (b.default_value === undefined && renames.size && dv !== null) dv = Array.isArray(dv) ? dv.map((x) => renames.get(x) ?? x) : typeof dv === "string" ? renames.get(dv) ?? dv : dv;
    if (!okDefault(newType, opts, dv)) { if (b.default_value !== undefined) throw new ApiError(422, "bad_default"); dv = null; }
    const global = b.is_global ?? d.isGlobal;
    if (b.collections) await checkCollections(req.auth.userId, b.collections);
    await write(req.auth.userId, async (tx) => {
      await tx.update(noteProperties).set({ name: b.name, type: newType, options: opts, colored: isChoice(newType) ? (b.colored ?? d.colored) : false, isGlobal: global, defaultValue: dv, position: b.position }).where(eq(noteProperties.id, id));
      if (b.collections) {
        await tx.delete(notePropertyCollections).where(eq(notePropertyCollections.propertyId, id));
        const ids = [...new Set(b.collections)];
        if (ids.length) await tx.insert(notePropertyCollections).values(ids.map((c) => ({ propertyId: id, collectionId: c })));
      }
    }).catch(dupe);
    if (valueFn) await rewrite(id, scope, valueFn);
    return reply.code(204).send();
  });

  // values stay behind in the documents under the old id; nothing reads them once the definition is gone
  app.delete("/notes/properties/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const d = await defOf(db, id);
    if (!d || d.ownerId !== req.auth.userId) throw new ApiError(404, "not_found");
    await write(req.auth.userId, (tx) => tx.delete(noteProperties).where(eq(noteProperties.id, id)));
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
    let defs = await defsFor(db, a.collectionId);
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
      properties: defs.map((x) => out(x, { mine: x.ownerId === req.auth.userId })), backlinks: await backlinksOf(db, req.auth.userId, id),
    };
  });
}
