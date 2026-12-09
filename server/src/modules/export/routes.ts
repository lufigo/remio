import { and, eq, inArray, isNull } from "drizzle-orm";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import yazl from "yazl";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { attachments, listMembers, lists, noteCollections, noteDocs, noteMembers, noteNodes, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { ENTITIES } from "../sync/entities.js";

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^\.+/, "_").slice(0, 200) || "file";

function plain(entity: string, row: any) {
  const spec = ENTITIES[entity]!;
  const o: Record<string, unknown> = { id: row.id };
  if (spec.listCol === "listId") o.list_id = row.listId;
  for (const [n, f] of Object.entries(spec.fields)) o[n] = f.out ? f.out(row[f.col]) : row[f.col];
  return o; // storage_key, hlc, seq and tokens are never part of an export
}

/** `userId` limits the export to the lists that user is a member of (their own data); without it everything. */
export async function buildExport(db: Db, userId?: string) {
  return db.transaction(async (tx) => {
    let ids: string[] | null = null;
    if (userId) {
      ids = (await tx.select({ id: listMembers.listId }).from(listMembers)
        .innerJoin(lists, eq(lists.id, listMembers.listId))
        .where(and(eq(listMembers.userId, userId), isNull(listMembers.deletedAt), isNull(lists.deletedAt)))).map((r) => r.id);
    }
    const out: Record<string, unknown[]> = {};
    for (const [entity, spec] of Object.entries(ENTITIES)) {
      const t = spec.table;
      out[`${entity}s`] = ids && !ids.length ? []
        : (await tx.select().from(t).where(and(isNull(t.deletedAt), ids ? inArray(t[spec.listCol], ids) : undefined))).map((r: any) => plain(entity, r));
    }
    const memberIds = new Set((out.list_members as { user_id: string }[]).map((m) => m.user_id));
    const people = (await tx.select().from(users)).filter((u) => !ids || memberIds.has(u.id)).map((u) =>
      ids ? { id: u.id, display_name: u.displayName }
          : { id: u.id, display_name: u.displayName, role: u.role, status: u.status, created_at: u.createdAt.toISOString() });
    const files = (await tx.select({ id: attachments.id, listId: attachments.listId, key: attachments.storageKey, name: attachments.filename })
      .from(attachments).where(and(isNull(attachments.deletedAt), eq(attachments.status, "uploaded"))))
      .filter((a) => !ids || ids.includes(a.listId));
    // notes: the user's own collections (or everything for the admin), without trash; text is the plain text of each note
    const cols = (await tx.select({ id: noteCollections.id, name: noteCollections.name, color: noteCollections.color, icon: noteCollections.icon })
      .from(noteCollections).where(and(isNull(noteCollections.deletedAt), userId
        ? inArray(noteCollections.id, tx.select({ id: noteMembers.collectionId }).from(noteMembers).where(eq(noteMembers.userId, userId))) : undefined)));
    const colIds = cols.map((c) => c.id);
    const nodes = !colIds.length ? [] : (await tx.select({ id: noteNodes.id, collection_id: noteNodes.collectionId, parent_id: noteNodes.parentId, kind: noteNodes.kind, name: noteNodes.name, text: noteDocs.text })
      .from(noteNodes).leftJoin(noteDocs, eq(noteDocs.nodeId, noteNodes.id))
      .where(and(isNull(noteNodes.deletedAt), inArray(noteNodes.collectionId, colIds)))).map((n) => ({ ...n, text: n.kind === "note" ? n.text ?? "" : undefined }));
    return { people, out, files, notes: { collections: cols, nodes } };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export function exportRoutes(app: FastifyInstance, o: { db: Db; config: Config; authenticate: any }) {
  const root = path.resolve(o.config.DATA_DIR, "attachments");
  const limit = { config: { rateLimit: { max: o.config.EXPORT_RATE_LIMIT_MAX, timeWindow: "1 minute" } } };

  async function send(reply: any, userId?: string) {
    const { people, out, files, notes } = await buildExport(o.db, userId);
    const zip = new yazl.ZipFile();
    const entries: Record<string, string> = {};
    for (const f of files) {
      const p = path.resolve(root, f.key);
      if (!p.startsWith(root + path.sep) || !(await stat(p).catch(() => null))?.isFile()) continue; // missing file: keep the metadata, skip the bytes
      entries[f.id] = `attachments/${f.id}/${safeName(f.name)}`;
      zip.addFile(p, entries[f.id]!);
    }
    // each note also as a readable text file: notes/<collection>/<folders>/<name>.txt (parents come from the tree, trashed parents are absent)
    const byId = new Map(notes.nodes.map((n) => [n.id, n]));
    const used = new Set<string>();
    for (const n of notes.nodes) {
      if (n.kind !== "note") continue;
      const parts = [safeName(notes.collections.find((c) => c.id === n.collection_id)!.name)];
      const chain: string[] = [];
      for (let p = n.parent_id ? byId.get(n.parent_id) : undefined; p; p = p.parent_id ? byId.get(p.parent_id) : undefined) chain.unshift(safeName(p.name));
      let file = `notes/${[...parts, ...chain, safeName(n.name)].join("/")}`, i = 1;
      while (used.has(file)) file = `notes/${[...parts, ...chain, safeName(n.name)].join("/")} (${++i})`;
      used.add(file);
      zip.addBuffer(Buffer.from(n.text ?? ""), `${file}.txt`);
    }
    const attachmentsOut = (out.attachments as { id: string }[]).map((a) => ({ ...a, file: entries[a.id] ?? null }));
    const data = { format: "remio-export", version: 1, exported_at: new Date().toISOString(), scope: userId ? "user" : "all", users: people, ...out, attachments: attachmentsOut, notes };
    zip.addBuffer(Buffer.from(JSON.stringify(data, null, 2)), "data.json");
    zip.end();
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="remio-export-${new Date().toISOString().slice(0, 10)}.zip"`)
      .header("cache-control", "no-store")
      .send(zip.outputStream);
  }

  app.get("/me/export", { preHandler: o.authenticate, ...limit }, (req, reply) => send(reply, req.auth.userId));

  app.get("/admin/export", {
    preHandler: [o.authenticate, async (req: any) => { if (req.auth.role !== "admin") throw new ApiError(403, "forbidden"); }], ...limit,
  }, async (req, reply) => {
    const { user_id } = z.object({ user_id: z.string().uuid().optional() }).parse(req.query);
    if (user_id && !(await o.db.select({ id: users.id }).from(users).where(eq(users.id, user_id))).length) throw new ApiError(404, "not_found");
    req.log.info({ admin: req.auth.userId, scope: user_id ?? "all" }, "admin export");
    return send(reply, user_id);
  });
}
