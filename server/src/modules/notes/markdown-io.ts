import { randomUUID } from "node:crypto";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { unzipSync } from "fflate";
import { generateKeyBetween } from "fractional-indexing";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import * as Y from "yjs";
import yazl from "yazl";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { noteDocs, noteCollections, noteFiles, noteMembers, noteNodes, notePropertyCollections, noteProperties, noteRefs, noteVersions, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { collectionAccess, need, noteAccess } from "./access.js";
import { frontMatter, fillFragment, parseMarkdown, toMarkdown } from "./markdown.js";
import { sniffImage } from "./files.js";
import { restoreVersion } from "./history.js";
import { cleanProps, defsFor, MAX_DEFS } from "./props.js";
import { docJson, plainText, refsOf } from "./text.js";
import type { LiveAccess } from "./ws.js";

const uuid = z.string().uuid();
const MAX_NOTES = 2000, MAX_MD = 2 * 1024 * 1024, MAX_UNZIPPED = 200 * 1024 * 1024;
/** An optional entry of the archive: which existing notes the files replace (D-122). A dotfile, so older servers skip it. */
const MANIFEST = ".remio-import.json";
const manifest = z.object({ replace: z.record(z.string(), uuid) });
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_").trim().slice(0, 120) || "bez názvu";
const rfc5987 = (s: string) => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
type Node = typeof noteNodes.$inferSelect;

/** Markdown and ZIP import and export of notes (D-062): `# title`-less .md files with a YAML header, folders as folders, files in attachments/. */
export function noteMarkdownRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any; live: LiveAccess }) {
  const { db, config } = o;
  const root = path.resolve(config.DATA_DIR, "attachments");
  const pre = { preHandler: o.authenticate };

  // ------------------------------------------------------------ export
  async function build(userId: string, collectionId: string, top: Node | null, member: boolean) {
    const all = await db.select().from(noteNodes).where(and(eq(noteNodes.collectionId, collectionId), isNull(noteNodes.deletedAt)));
    const byId = new Map(all.map((n) => [n.id, n]));
    const kids = (id: string | null) => all.filter((n) => n.parentId === id).sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    const defs = await defsFor(db, collectionId);
    const notes: Node[] = [];
    const paths = new Map<string, string>(); // node id -> path inside the archive
    const place = (parent: string | null, dir: string) => {
      const used = new Set<string>();
      for (const n of kids(parent)) {
        let base = safeName(n.title), name = n.kind === "note" ? base + ".md" : base;
        for (let i = 2; used.has(name.toLowerCase()); i++) name = n.kind === "note" ? `${base} (${i}).md` : `${base} (${i})`;
        used.add(name.toLowerCase());
        paths.set(n.id, dir + name);
        if (n.kind === "note") notes.push(n); else place(n.id, dir + name + "/");
      }
    };
    if (top?.kind === "note") { notes.push(top); paths.set(top.id, safeName(top.title) + ".md"); } else place(top?.id ?? null, "");
    if (notes.length > MAX_NOTES * 5) throw new ApiError(413, "too_large");
    const ids = notes.map((n) => n.id);
    const docs = new Map((ids.length ? await db.select().from(noteDocs).where(inArray(noteDocs.noteId, ids)) : []).map((d) => [d.noteId, d]));
    const files = ids.length ? await db.select().from(noteFiles).where(inArray(noteFiles.noteId, ids)) : [];
    const people = new Map((await db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, (await db.select({ u: noteMembers.userId }).from(noteMembers).where(eq(noteMembers.collectionId, collectionId))).map((m) => m.u)))).map((u) => [u.id, u.name]));

    const out: { name: string; text?: string; file?: string }[] = [];
    const filePaths = new Map<string, string>();
    for (const f of files) { const p = `attachments/${f.id}/${safeName(f.name)}`; filePaths.set(f.id, p); out.push({ name: p, file: path.resolve(root, f.storageKey) }); }
    for (const n of notes) {
      const doc = new Y.Doc(), row = docs.get(n.id);
      if (row) Y.applyUpdate(doc, row.state);
      const mine = paths.get(n.id)!, up = "../".repeat(mine.split("/").length - 1);
      const props = defs.sort((a, b) => (a.position < b.position ? -1 : 1)).map((d) => {
        const v = row?.props?.[d.id] ?? null;
        return { name: d.name, value: (d.type === "user" || d.type === "note") && !member ? null : d.type === "user" && typeof v === "string" ? people.get(v) ?? null : d.type === "note" && typeof v === "string" ? (byId.get(v) ? `[[${byId.get(v)!.title}]]` : null) : v };
      });
      const text = frontMatter(props) + toMarkdown(docJson(doc), { filePath: (id) => (filePaths.has(id) ? up + filePaths.get(id)! : null) });
      out.push({ name: mine, text });
    }
    return out;
  }

  async function send(reply: any, userId: string, collectionId: string, top: Node | null, title: string, member = true) {
    const entries = await build(userId, collectionId, top, member); // a sharee gets no names or titles of people and notes outside what they may open
    const md = entries.filter((e) => e.text !== undefined), hasFiles = entries.some((e) => e.file);
    if (top?.kind === "note" && !hasFiles) {
      return reply.header("content-type", "text/markdown; charset=utf-8").header("content-disposition", `attachment; filename*=UTF-8''${rfc5987(safeName(title) + ".md")}`).header("cache-control", "no-store").send(md[0]!.text);
    }
    const zip = new yazl.ZipFile();
    for (const e of entries) {
      if (e.text !== undefined) zip.addBuffer(Buffer.from(e.text), e.name);
      else if (e.file && (await stat(e.file).catch(() => null))?.isFile() && e.file.startsWith(root + path.sep)) zip.addFile(e.file, e.name);
    }
    zip.end();
    return reply.header("content-type", "application/zip").header("content-disposition", `attachment; filename*=UTF-8''${rfc5987(safeName(title) + ".zip")}`).header("cache-control", "no-store").send(zip.outputStream);
  }
  const limit = { config: { rateLimit: { max: config.EXPORT_RATE_LIMIT_MAX, timeWindow: "1 minute" } } };

  app.get("/notes/nodes/:id/markdown", { ...pre, ...limit }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const a = need(await noteAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    if (a.trashed) throw new ApiError(404, "not_found");
    const [n] = await db.select().from(noteNodes).where(eq(noteNodes.id, id));
    return send(reply, req.auth.userId, a.collectionId, n!, n!.title, a.memberRole !== null);
  });
  app.get("/notes/collections/:id/markdown", { ...pre, ...limit }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const c = need(await collectionAccess(db, req.auth.userId, id), "owner", "editor", "viewer");
    if (c.trashed) throw new ApiError(404, "not_found");
    const [coll] = await db.execute(sql`select name from note_collections where id = ${id}`).then((r) => r.rows as { name: string }[]);
    return send(reply, req.auth.userId, id, null, coll?.name ?? "poznámky");
  });

  // ------------------------------------------------------------ import
  const q = z.object({ name: z.string().trim().min(1).max(255), parent_id: uuid.optional() });

  const changed = async (collectionId: string) => {
    const members = await db.select({ u: noteMembers.userId }).from(noteMembers).where(eq(noteMembers.collectionId, collectionId));
    o.notifier.notesChanged(members.map((m) => m.u));
  };

  /** Markdown as blocks of a note's document, for a client that puts the text into an open note; the YAML header is left out. */
  app.post("/notes/markdown", { ...pre, config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, bodyLimit: MAX_MD * 2 }, async (req) => {
    const { text } = z.object({ text: z.string().max(MAX_MD) }).parse(req.body);
    return { blocks: parseMarkdown(text).blocks };
  });

  /** Takes an import back: what it created goes to the trash, what it replaced gets its former state (D-122). */
  app.post("/notes/collections/:id/import/undo", pre, async (req, reply) => {
    const { id: collectionId } = z.object({ id: uuid }).parse(req.params);
    const { created, replaced } = z.object({ created: z.array(uuid).max(MAX_NOTES * 5), replaced: z.array(uuid).max(MAX_NOTES) }).parse(req.body);
    const userId = req.auth.userId;
    const c = need(await collectionAccess(db, userId, collectionId), "owner", "editor");
    if (c.trashed) throw new ApiError(409, "trashed");
    if (created.length) await db.update(noteNodes).set({ deletedAt: new Date() })
      .where(and(eq(noteNodes.collectionId, collectionId), inArray(noteNodes.id, created), eq(noteNodes.createdBy, userId), isNull(noteNodes.deletedAt)));
    o.live.revalidate();
    const versions = replaced.length ? await db.select({ v: noteVersions }).from(noteVersions).innerJoin(noteNodes, eq(noteNodes.id, noteVersions.noteId))
      .where(and(inArray(noteVersions.id, replaced), eq(noteNodes.collectionId, collectionId), eq(noteNodes.kind, "note"), isNull(noteNodes.deletedAt))) : [];
    for (const { v } of versions) await restoreVersion(db, o.live, v, userId);
    await changed(collectionId);
    return reply.code(204).send();
  });

  app.post("/notes/collections/:id/import", { ...pre, ...limit, bodyLimit: Math.max(config.MAX_ATTACHMENT_BYTES * 4, 64 * 1024 * 1024) }, async (req, reply) => {
    const { id: collectionId } = z.object({ id: uuid }).parse(req.params);
    const { name, parent_id: parentId } = q.parse(req.query);
    const c = need(await collectionAccess(db, req.auth.userId, collectionId), "owner", "editor");
    if (c.trashed) throw new ApiError(409, "trashed");
    const [{ collectionOwner }] = (await db.select({ collectionOwner: noteCollections.ownerId }).from(noteCollections).where(eq(noteCollections.id, collectionId))) as [{ collectionOwner: string }];
    if (parentId) {
      const p = need(await noteAccess(db, req.auth.userId, parentId), "owner", "editor");
      if (p.kind !== "folder" || p.trashed || p.collectionId !== collectionId) throw new ApiError(409, "bad_parent");
    }
    // the octet-stream parser hands over the raw stream, so the size cap is ours to enforce
    const cap = Math.max(config.MAX_ATTACHMENT_BYTES * 4, 64 * 1024 * 1024);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const d of req.body as AsyncIterable<Buffer>) { size += d.length; if (size > cap) throw new ApiError(413, "too_large"); parts.push(d); }
    const bytes = Buffer.concat(parts);
    if (!bytes.length) throw new ApiError(422, "empty");

    // the entries: a ZIP is read with a size cap on what it claims to hold, a lone .md is one entry
    const entries = new Map<string, Uint8Array>();
    let wanted: Record<string, string> = {};
    if (bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
      let total = 0;
      try {
        const got = unzipSync(new Uint8Array(bytes), { filter: (f) => {
          if (f.name === MANIFEST && f.originalSize <= MAX_MD) return true;
          if (f.name.endsWith("/") || /(^|\/)(__MACOSX|\.[^/]*)(\/|$)/.test(f.name)) return false; // dotfiles and folders (.obsidian, .DS_Store)
          total += f.originalSize;
          if (total > MAX_UNZIPPED || entries.size >= MAX_NOTES * 5) throw new ApiError(413, "too_large");
          entries.set(f.name, new Uint8Array(0));
          return true;
        } });
        const head = got[MANIFEST];
        if (head) {
          const m = manifest.safeParse(JSON.parse(Buffer.from(head).toString("utf8")));
          if (!m.success) throw new ApiError(422, "bad_archive");
          wanted = m.data.replace;
          delete got[MANIFEST];
        }
        for (const [k, v] of Object.entries(got)) entries.set(k, v);
      } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(422, "bad_archive"); }
    } else {
      if (!/\.(md|markdown)$/i.test(name)) throw new ApiError(422, "unsupported");
      entries.set(name, new Uint8Array(bytes));
    }
    const mdPaths = [...entries.keys()].filter((p) => /\.(md|markdown)$/i.test(p) && entries.get(p)!.length <= MAX_MD).sort();
    if (!mdPaths.length) throw new ApiError(422, "no_notes");
    if (mdPaths.length > MAX_NOTES) throw new ApiError(413, "too_many");

    const defs = await defsFor(db, collectionId);
    const titleOf = (p: string) => p.split("/").pop()!.replace(/\.(md|markdown)$/i, "").slice(0, 500) || "bez názvu";
    // a replaced note must be a live note of the very place the import goes to; anything else becomes a new note
    const here = parentId ? eq(noteNodes.parentId, parentId) : isNull(noteNodes.parentId);
    const ids = [...new Set(mdPaths.filter((p) => Object.hasOwn(wanted, p)).map((p) => wanted[p]!.toLowerCase()))];
    const free = new Set((ids.length ? await db.select({ id: noteNodes.id }).from(noteNodes)
      .where(and(eq(noteNodes.collectionId, collectionId), here, inArray(noteNodes.id, ids), eq(noteNodes.kind, "note"), isNull(noteNodes.deletedAt))) : []).map((n) => n.id));
    const replaces = new Map<string, string>(); // archive path -> the existing note, each at most once
    for (const p of mdPaths) { const w = Object.hasOwn(wanted, p) ? wanted[p]!.toLowerCase() : null; if (w && free.delete(w)) replaces.set(p, w); }
    const rewrites: { id: string; blocks: ReturnType<typeof parseMarkdown>["blocks"]; values: Record<string, unknown> }[] = [];
    const idOfPath = new Map(mdPaths.map((p) => [p, replaces.get(p) ?? randomUUID()]));
    const idOfTitle = new Map<string, string>();
    for (const p of mdPaths) if (!idOfTitle.has(titleOf(p).toLowerCase())) idOfTitle.set(titleOf(p).toLowerCase(), idOfPath.get(p)!);

    const written: string[] = [];
    const folders = new Map<string, string>(); // folder path -> node id
    const next = new Map<string, string>(); // parent key -> position after its last child so far
    const after = (parent: string | null) => { const k = parent ?? ""; const pos = generateKeyBetween(next.get(k) ?? null, null); next.set(k, pos); return pos; };
    const nodeRows: (typeof noteNodes.$inferInsert)[] = [], docRows: (typeof noteDocs.$inferInsert)[] = [], fileRows: (typeof noteFiles.$inferInsert)[] = [], refRows: (typeof noteRefs.$inferInsert)[] = [];
    const newDefs: (typeof noteProperties.$inferInsert)[] = [];
    const defList = defs.map((d) => ({ id: d.id, name: d.name, type: d.type, options: d.options }));
    // names are unique per owner: a property the owner has in another collection is linked to this one, not made again
    const elsewhere = (await db.select().from(noteProperties).where(eq(noteProperties.ownerId, collectionOwner))).filter((d) => !defs.some((x) => x.id === d.id));
    const linked: string[] = [];
    const blobs = new Map<string, Uint8Array>(); // stored file id -> bytes
    const fileOf = new Map<string, { id: string; name: string; image: boolean; size: number }>(); // archive path -> stored file (a file used by two notes is stored once per note)

    // a file referenced by its name alone is found by its basename: one lookup per reference, never a scan of every entry
    // (a scan per reference made a small archive with many entries and many references block the server for minutes)
    const byBase = new Map<string, string>();
    for (const k of entries.keys()) if (k.includes("/")) { const b = path.posix.basename(k).toLowerCase(); if (!byBase.has(b)) byBase.set(b, k); }
    let storedBytes = 0;

    try {
      const folderOf = (dir: string): string | null => {
        if (!dir) return parentId ?? null;
        const known = folders.get(dir);
        if (known) return known;
        const up = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
        const parent = folderOf(up);
        const fid = randomUUID();
        folders.set(dir, fid);
        nodeRows.push({ id: fid, collectionId, parentId: parent, kind: "folder", title: dir.split("/").pop()!.slice(0, 500), position: after(parent), createdBy: req.auth.userId });
        return fid;
      };
      // an existing note's position among its new siblings: after the last one already there
      const sibs = await db.select({ p: noteNodes.position }).from(noteNodes).where(and(eq(noteNodes.collectionId, collectionId), here));
      const last = sibs.map((x) => x.p).sort().pop();
      if (last) next.set(parentId ?? "", last);
      for (const p of mdPaths) {
        const nid = idOfPath.get(p)!, dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
        const parent = folderOf(dir);
        const myFiles: typeof fileRows = [];
        const resolveFile = (ref: string) => {
          const rel = path.posix.normalize(path.posix.join(dir, ref)), base = byBase.get(path.posix.basename(ref).toLowerCase()), cands = [rel, path.posix.normalize(ref), ...(base ? [base] : [])];
          const hit = cands.find((k) => entries.has(k) && !/\.(md|markdown)$/i.test(k) && !k.startsWith("../"));
          if (!hit) return null;
          const data = entries.get(hit)!, key = `${nid}:${hit}`;
          if (!data.length || data.length > config.MAX_ATTACHMENT_BYTES) return null;
          const known = fileOf.get(key);
          if (known) return known;
          // a file shared by many notes is stored once per note: the copies together stay within what the archive may hold
          if (storedBytes + data.length > MAX_UNZIPPED || fileOf.size >= MAX_NOTES * 5) return null;
          storedBytes += data.length;
          const fid = randomUUID(), buf = Buffer.from(data), mime = sniffImage(buf), fname = safeName(hit.split("/").pop()!);
          const f = { id: fid, name: fname, image: !!mime, size: buf.length };
          fileOf.set(key, f);
          blobs.set(fid, data);
          written.push(path.resolve(root, `notes/${fid}`));
          myFiles.push({ id: fid, noteId: nid, name: fname, mime: mime ?? "application/octet-stream", kind: mime ? "image" : "file", sizeBytes: buf.length, storageKey: `notes/${fid}`, createdBy: req.auth.userId });
          return f;
        };
        const md = parseMarkdown(Buffer.from(entries.get(p)!).toString("utf8"), { resolveTitle: (t) => idOfTitle.get(t.toLowerCase()) ?? null, resolveFile });
        const doc = new Y.Doc();
        fillFragment(doc.getXmlFragment("default"), md.blocks);
        // the header becomes properties: matched to a definition by name, otherwise a new definition of the fitting type
        const values: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(md.props)) {
          if (v === null) continue;
          let name = k.slice(0, 100);
          const named = (n: string) => (x: { name: string }) => x.name.toLowerCase() === n.toLowerCase();
          const other = elsewhere.find(named(name));
          // an editor must not see the options of a property from a collection they may not know, so theirs gets its own name
          if (other && collectionOwner !== req.auth.userId) for (let i = 2; elsewhere.some(named(name)); i++) name = `${k.slice(0, 90)} ${i}`;
          let d = defList.find(named(name));
          if (!d && other && collectionOwner === req.auth.userId && defList.length < MAX_DEFS) {
            d = { id: other.id, name: other.name, type: other.type, options: other.options };
            defList.push(d);
            linked.push(d.id);
          }
          if (!d && defList.length < MAX_DEFS) {
            const type = Array.isArray(v) ? "multi" : typeof v === "number" ? "number" : typeof v === "boolean" ? "checkbox" : /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? "date" : "text";
            d = { id: randomUUID(), name, type, options: [] };
            defList.push(d);
            newDefs.push({ id: d.id, ownerId: collectionOwner, name: d.name, type, options: [], position: after(`def:${collectionId}`) });
          }
          if (!d) continue;
          if (d.type === "multi" && Array.isArray(v)) for (const x of v) if (typeof x === "string" && !d.options.some((y) => y.name.toLowerCase() === x.toLowerCase()) && d.options.length < 50) { d.options.push({ name: x.slice(0, 100), color: null }); const nd = newDefs.find((z) => z.id === d!.id); if (nd) nd.options = d.options; }
          if (d.type === "select" && typeof v === "string" && !d.options.some((y) => y.name === v)) continue;
          values[d.id] = v;
        }
        if (replaces.has(p)) {
          rewrites.push({ id: nid, blocks: md.blocks, values });
          fileRows.push(...myFiles);
          continue;
        }
        for (const [k, v] of Object.entries(values)) doc.getMap("props").set(k, v);
        const refs = refsOf(doc);
        docRows.push({ noteId: nid, state: Buffer.from(Y.encodeStateAsUpdate(doc)), text: plainText(doc), props: cleanProps(defList.map((d) => ({ id: d.id, type: d.type, options: d.options })), doc.getMap("props").toJSON()) });
        refRows.push(...refs.notes.filter((t) => t !== nid).map((target) => ({ fromNote: nid, kind: "note" as const, target })));
        nodeRows.push({ id: nid, collectionId, parentId: parent, kind: "note", title: titleOf(p), position: after(parent), createdBy: req.auth.userId });
        fileRows.push(...myFiles);
      }
      // the bytes first: a file without a row is swept after a day, a row without bytes would be a broken link
      for (const f of fileRows) {
        await mkdir(path.dirname(path.resolve(root, f.storageKey)), { recursive: true });
        await writeFile(path.resolve(root, f.storageKey), blobs.get(f.id as string)!, { flag: "wx" });
      }
      const created = nodeRows.filter((n) => n.parentId === (parentId ?? null)).map((n) => n.id as string);
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(3)`);
        const [{ n }] = (await tx.execute(sql`select count(*)::int as n from note_properties where owner_id = ${collectionOwner}`)).rows as [{ n: number }];
        if (n + newDefs.length > MAX_DEFS) throw new ApiError(409, "limit");
        if (newDefs.length) {
          await tx.insert(noteProperties).values(newDefs);
          await tx.insert(notePropertyCollections).values(newDefs.map((x) => ({ propertyId: x.id as string, collectionId })));
        }
        if (linked.length) await tx.insert(notePropertyCollections).values(linked.map((propertyId) => ({ propertyId, collectionId }))).onConflictDoNothing();
        // parents come before children in nodeRows: a folder is pushed before the notes and folders under it
        for (let i = 0; i < nodeRows.length; i += 200) await tx.insert(noteNodes).values(nodeRows.slice(i, i + 200));
        for (let i = 0; i < docRows.length; i += 50) await tx.insert(noteDocs).values(docRows.slice(i, i + 50));
        for (let i = 0; i < fileRows.length; i += 200) await tx.insert(noteFiles).values(fileRows.slice(i, i + 200));
        const known = new Set([...nodeRows.map((n) => n.id as string), ...replaces.values()]);
        const refs = refRows.filter((r) => known.has(r.target));
        if (refs.length) await tx.insert(noteRefs).values(refs).onConflictDoNothing();
      });
      written.length = 0; // the rows are in: a failure below must not take their files away
      // the text of a replaced note changes in its live document, so open editors follow; what it held stays in its history
      const replaced: string[] = [];
      for (const w of rewrites) {
        let before = Buffer.alloc(0), text = "";
        await o.live.edit(w.id, (doc) => {
          before = Buffer.from(Y.encodeStateAsUpdate(doc));
          text = plainText(doc);
          const frag = doc.getXmlFragment("default");
          frag.delete(0, frag.length);
          fillFragment(frag, w.blocks);
          for (const [k, v] of Object.entries(w.values)) doc.getMap("props").set(k, v);
        });
        const id = randomUUID();
        await db.insert(noteVersions).values({ id, noteId: w.id, state: before, text, reason: "restore", createdBy: req.auth.userId });
        replaced.push(id);
      }
      await changed(collectionId);
      // `created` and `replaced` are what import/undo takes back
      return reply.code(201).send({ notes: docRows.length + rewrites.length, folders: folders.size, files: fileRows.length, top: created.length, created, replaced });
    } catch (e) {
      await Promise.all(written.map((p) => rm(p, { force: true })));
      throw e;
    }
  });
}
