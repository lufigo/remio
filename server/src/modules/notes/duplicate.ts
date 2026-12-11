import { randomUUID } from "node:crypto";
import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import * as Y from "yjs";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { noteDocs, noteFiles, noteMembers, noteNodes, noteTaskLinks } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { needMember, noteAccess } from "./access.js";
import { remapFiles } from "./templates.js";
import { plainText } from "./text.js";

const uuid = z.string().uuid();
const body = z.strictObject({ id: uuid, position: z.string().min(1).max(100), title: z.string().min(1).max(500) });
const MAX_NODES = 500;

/**
 * Duplicate a note, or a folder with everything in it, next to the original. Content, property values and files are copied
 * (files first on disk: a copy without its row is swept after a day, a row without its file would be a broken link);
 * comments, versions and templates flags stay with the original.
 */
export function noteDuplicateRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const root = path.resolve(o.config.DATA_DIR, "attachments");

  app.post("/notes/nodes/:id/duplicate", { preHandler: o.authenticate }, async (req, reply) => {
    const { id: source } = z.object({ id: uuid }).parse(req.params);
    const b = body.parse(req.body);
    const a = needMember(await noteAccess(db, req.auth.userId, source), "owner", "editor");
    if (a.trashed) throw new ApiError(409, "trashed");
    const live = await db.select().from(noteNodes).where(and(eq(noteNodes.collectionId, a.collectionId), isNull(noteNodes.deletedAt)));
    const top = live.find((n) => n.id === source);
    if (!top) throw new ApiError(404, "not_found");
    // the subtree, parents before children
    const kids = new Map<string, typeof live>();
    for (const n of live) if (n.parentId) (kids.get(n.parentId) ?? kids.set(n.parentId, []).get(n.parentId)!).push(n);
    const order = [top];
    for (let i = 0; i < order.length; i++) order.push(...(kids.get(order[i]!.id) ?? []));
    if (order.length > MAX_NODES) throw new ApiError(409, "too_large");
    const ids = new Map(order.map((n, i) => [n.id, i === 0 ? b.id : randomUUID()]));
    const noteIds = order.filter((n) => n.kind === "note").map((n) => n.id);

    const docs = noteIds.length ? await db.select().from(noteDocs).where(inArray(noteDocs.noteId, noteIds)) : [];
    const files = noteIds.length ? await db.select().from(noteFiles).where(inArray(noteFiles.noteId, noteIds)) : [];
    const made = files.map((f) => ({ f, id: randomUUID() }));
    const copied: string[] = [];
    try {
      for (const { f, id } of made) {
        const dest = path.resolve(root, `notes/${id}`);
        await mkdir(path.dirname(dest), { recursive: true });
        await copyFile(path.resolve(root, f.storageKey), dest);
        copied.push(dest);
      }
      const fileIds = new Map(made.map(({ f, id }) => [f.id, id]));
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(3)`);
        for (const n of order) {
          const ins = await tx.insert(noteNodes).values({
            id: ids.get(n.id)!, collectionId: a.collectionId, parentId: n === top ? top.parentId : ids.get(n.parentId!)!, kind: n.kind,
            title: n === top ? b.title : n.title, icon: n.icon, color: n.color, position: n === top ? b.position : n.position, createdBy: req.auth.userId,
          }).onConflictDoNothing().returning();
          if (!ins.length) throw new ApiError(409, "conflict");
        }
        for (const d of docs) {
          const old = new Y.Doc(), doc = new Y.Doc();
          Y.applyUpdate(old, d.state);
          doc.getXmlFragment("default").insert(0, old.getXmlFragment("default").toArray().map((x) => (x as Y.XmlElement | Y.XmlText).clone()));
          for (const [k, v] of old.getMap("props").entries()) doc.getMap("props").set(k, v);
          remapFiles(doc, fileIds);
          await tx.insert(noteDocs).values({ noteId: ids.get(d.noteId)!, state: Buffer.from(Y.encodeStateAsUpdate(doc)), text: plainText(doc), props: d.props });
          // the copy keeps who added its task references, so it shows the same done states as the original
          await tx.execute(sql`insert into ${noteTaskLinks} (note_id, task_id, added_by) select ${ids.get(d.noteId)!}, task_id, added_by from ${noteTaskLinks} where note_id = ${d.noteId}`);
        }
        for (const { f, id } of made) await tx.insert(noteFiles).values({ id, noteId: ids.get(f.noteId)!, name: f.name, mime: f.mime, kind: f.kind, sizeBytes: f.sizeBytes, storageKey: `notes/${id}`, createdBy: req.auth.userId });
      });
    } catch (e) {
      await Promise.all(copied.map((p) => rm(p, { force: true })));
      throw e;
    }
    const members = await db.select({ u: noteMembers.userId }).from(noteMembers).where(eq(noteMembers.collectionId, a.collectionId));
    o.notifier.notesChanged(members.map((m) => m.u));
    return reply.code(201).send({ id: b.id });
  });
}
