import { and, eq, inArray, isNull } from "drizzle-orm";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import yazl from "yazl";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { attachments, listMembers, lists, noteCollections, noteDocs, noteFiles, noteMembers, noteNodes, noteShares, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { ENTITIES } from "../sync/entities.js";
import { noteAccess } from "../notes/access.js";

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
    // notes: live collections the user is a member of (everything for the admin), without trashed subtrees
    const colls = (await tx.select({ c: noteCollections }).from(noteCollections)
      .innerJoin(noteMembers, and(eq(noteMembers.collectionId, noteCollections.id), userId ? eq(noteMembers.userId, userId) : undefined))
      .where(isNull(noteCollections.deletedAt))).map((r) => r.c);
    const collIds = [...new Set(colls.map((c) => c.id))];
    const nodes = collIds.length ? await tx.select().from(noteNodes).where(inArray(noteNodes.collectionId, collIds)) : [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const live = (n: typeof nodes[number]): boolean => !n.deletedAt && (!n.parentId || (byId.has(n.parentId) && live(byId.get(n.parentId)!)));
    const liveNodes = nodes.filter(live);
    // notes shared one by one with this user (not through a collection): the note alone, detached from its tree
    const sharedNotes = [];
    if (userId) {
      for (const r of await tx.select({ n: noteNodes }).from(noteShares).innerJoin(noteNodes, eq(noteNodes.id, noteShares.noteId)).where(eq(noteShares.userId, userId))) {
        const a = await noteAccess(tx, userId, r.n.id);
        if (a && !a.trashed && !a.memberRole) sharedNotes.push(r.n);
      }
    }
    const noteIds = [...liveNodes.filter((n) => n.kind === "note"), ...sharedNotes].map((n) => n.id);
    const texts = new Map((noteIds.length ? await tx.select({ id: noteDocs.noteId, text: noteDocs.text }).from(noteDocs).where(inArray(noteDocs.noteId, noteIds)) : []).map((d) => [d.id, d.text]));
    const nfiles = noteIds.length ? await tx.select().from(noteFiles).where(inArray(noteFiles.noteId, noteIds)) : [];
    out.note_collections = [...new Map(colls.map((c) => [c.id, c])).values()].map((c) => ({ id: c.id, name: c.name, color: c.color, icon: c.icon, position: c.position }));
    out.note_nodes = [...liveNodes, ...sharedNotes.map((n) => ({ ...n, parentId: null, collectionId: null as unknown as string }))].map((n) => ({ id: n.id, collection_id: n.collectionId, parent_id: n.parentId, kind: n.kind, title: n.title, position: n.position, ...(n.kind === "note" ? { text: texts.get(n.id) ?? "" } : {}) }));
    out.note_files = nfiles.map((f) => ({ id: f.id, note_id: f.noteId, name: f.name, kind: f.kind, size_bytes: f.sizeBytes, _key: f.storageKey }));
    return { people, out, files };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export function exportRoutes(app: FastifyInstance, o: { db: Db; config: Config; authenticate: any }) {
  const root = path.resolve(o.config.DATA_DIR, "attachments");
  const limit = { config: { rateLimit: { max: o.config.EXPORT_RATE_LIMIT_MAX, timeWindow: "1 minute" } } };

  async function send(reply: any, userId?: string) {
    const { people, out, files } = await buildExport(o.db, userId);
    const zip = new yazl.ZipFile();
    const entries: Record<string, string> = {};
    for (const f of files) {
      const p = path.resolve(root, f.key);
      if (!p.startsWith(root + path.sep) || !(await stat(p).catch(() => null))?.isFile()) continue; // missing file: keep the metadata, skip the bytes
      entries[f.id] = `attachments/${f.id}/${safeName(f.name)}`;
      zip.addFile(p, entries[f.id]!);
    }
    const noteFilesOut = (out.note_files as { id: string; name: string; _key: string }[]).map(({ _key, ...f }) => {
      const p = path.resolve(root, _key);
      return { ...f, file: p.startsWith(root + path.sep) && existsSync(p) ? (zip.addFile(p, `notes-files/${f.id}/${safeName(f.name)}`), `notes-files/${f.id}/${safeName(f.name)}`) : null };
    });
    const attachmentsOut = (out.attachments as { id: string }[]).map((a) => ({ ...a, file: entries[a.id] ?? null }));
    const data = { format: "remio-export", version: 1, exported_at: new Date().toISOString(), scope: userId ? "user" : "all", users: people, ...out, note_files: noteFilesOut, attachments: attachmentsOut };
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
