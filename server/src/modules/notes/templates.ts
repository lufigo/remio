import { randomUUID } from "node:crypto";
import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import * as Y from "yjs";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { noteDocs, noteFiles, noteMembers, noteNodes, noteTaskLinks } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { cleanProps, defsFor } from "./props.js";
import { needMember, noteAccess } from "./access.js";
import { plainText } from "./text.js";

const uuid = z.string().uuid();
const body = z.strictObject({ id: uuid, parent_id: uuid.nullable().default(null), position: z.string().min(1).max(100), title: z.string().max(500).optional() });

/** Fills the placeholders of a template: {{datum}} (today, ISO) and {{název}} (the new title), keeping the marks of the surrounding text. */
export function fillPlaceholders(doc: Y.Doc, values: { date: string; title: string }) {
  const re = /\{\{\s*(datum|název|nazev)\s*\}\}/gi;
  const walk = (parent: Y.XmlFragment | Y.XmlElement) => {
    for (const n of parent.toArray()) {
      if (n instanceof Y.XmlElement) { walk(n); continue; }
      if (!(n instanceof Y.XmlText)) continue;
      // work on the plain string of the delta: XmlText.toString() renders marks as tags
      const plain = n.toDelta().map((d: { insert?: unknown }) => (typeof d.insert === "string" ? d.insert : "")).join("");
      for (const m of [...plain.matchAll(re)].reverse()) {
        const at = m.index!, attrs = attrsAt(n, at);
        n.delete(at, m[0].length);
        n.insert(at, /^dat/i.test(m[1]!) ? values.date : values.title, attrs);
      }
    }
  };
  const attrsAt = (t: Y.XmlText, index: number) => {
    let i = 0;
    for (const d of t.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
      const len = typeof d.insert === "string" ? d.insert.length : 1;
      if (index < i + len) return d.attributes ?? {};
      i += len;
    }
    return {};
  };
  walk(doc.getXmlFragment("default"));
}

/** Points the copy at its own files: an image src and an attachment id name a file of the note. */
export function remapFiles(doc: Y.Doc, ids: Map<string, string>) {
  const walk = (parent: Y.XmlFragment | Y.XmlElement) => {
    for (const n of parent.toArray()) {
      if (!(n instanceof Y.XmlElement)) continue;
      if (n.nodeName === "attachment") { const id = String(n.getAttribute("id") ?? ""); if (ids.has(id)) n.setAttribute("id", ids.get(id)!); }
      if (n.nodeName === "image") {
        const src = String(n.getAttribute("src") ?? "");
        const m = /^(\/api\/v1\/notes\/files\/)([0-9a-f-]{36})$/i.exec(src);
        if (m && ids.has(m[2]!)) n.setAttribute("src", m[1]! + ids.get(m[2]!)!);
      }
      walk(n);
    }
  };
  walk(doc.getXmlFragment("default"));
}

/** New note from a template (D-062): the content, the property values and the files are copied, the placeholders filled. */
export function noteTemplateRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const root = path.resolve(o.config.DATA_DIR, "attachments");

  app.post("/notes/nodes/:id/instantiate", { preHandler: o.authenticate }, async (req, reply) => {
    const { id: source } = z.object({ id: uuid }).parse(req.params);
    const b = body.parse(req.body);
    const a = needMember(await noteAccess(db, req.auth.userId, source), "owner", "editor");
    const [tpl] = await db.select().from(noteNodes).where(eq(noteNodes.id, source));
    if (a.kind !== "note" || a.trashed || !tpl?.isTemplate) throw new ApiError(409, "not_a_template");
    if (b.parent_id) {
      const p = needMember(await noteAccess(db, req.auth.userId, b.parent_id), "owner", "editor");
      if (p.kind !== "folder" || p.trashed || p.collectionId !== a.collectionId) throw new ApiError(409, "bad_parent");
    }
    const title = (b.title ?? tpl.title).slice(0, 500);

    const [row] = await db.select({ state: noteDocs.state }).from(noteDocs).where(eq(noteDocs.noteId, source));
    const files = await db.select().from(noteFiles).where(eq(noteFiles.noteId, source));
    // files first: a copy without its row is swept after a day, a row without its file would be a broken link
    const made = files.map((f) => ({ f, id: randomUUID() }));
    const copied: string[] = [];
    try {
      for (const { f, id } of made) {
        const dest = path.resolve(root, `notes/${id}`);
        await mkdir(path.dirname(dest), { recursive: true });
        await copyFile(path.resolve(root, f.storageKey), dest);
        copied.push(dest);
      }
      const doc = new Y.Doc(), old = new Y.Doc();
      if (row) Y.applyUpdate(old, row.state);
      doc.getXmlFragment("default").insert(0, old.getXmlFragment("default").toArray().map((n) => (n as Y.XmlElement | Y.XmlText).clone()));
      for (const [k, v] of old.getMap("props").entries()) doc.getMap("props").set(k, v);
      remapFiles(doc, new Map(made.map(({ f, id }) => [f.id, id])));
      fillPlaceholders(doc, { date: new Date().toISOString().slice(0, 10), title });
      const defs = await defsFor(db, a.collectionId);
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(3)`);
        const ins = await tx.insert(noteNodes).values({ id: b.id, collectionId: a.collectionId, parentId: b.parent_id, kind: "note", title, icon: tpl.icon, color: tpl.color, position: b.position, createdBy: req.auth.userId }).onConflictDoNothing().returning();
        if (!ins.length) throw new ApiError(409, "conflict");
        await tx.insert(noteDocs).values({ noteId: b.id, state: Buffer.from(Y.encodeStateAsUpdate(doc)), text: plainText(doc), props: cleanProps(defs, doc.getMap("props").toJSON()) });
        await tx.execute(sql`insert into ${noteTaskLinks} (note_id, task_id, added_by) select ${b.id}, task_id, added_by from ${noteTaskLinks} where note_id = ${source}`);
        for (const { f, id } of made) await tx.insert(noteFiles).values({ id, noteId: b.id, name: f.name, mime: f.mime, kind: f.kind, sizeBytes: f.sizeBytes, storageKey: `notes/${id}`, createdBy: req.auth.userId });
      });
    } catch (e) {
      await Promise.all(copied.map((p) => rm(p, { force: true })));
      throw e;
    }
    const members = await db.select({ u: noteMembers.userId }).from(noteMembers).where(eq(noteMembers.collectionId, a.collectionId));
    o.notifier.notesChanged(members.map((m) => m.u));
    return reply.code(201).send();
  });
}
