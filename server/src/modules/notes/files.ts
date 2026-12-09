import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { noteFiles } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { need, noteAccess } from "./access.js";

/** Raster formats only, recognised by their first bytes. SVG can carry script, so it is never an image here. */
export function sniffImage(b: Buffer): string | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && (b.toString("latin1", 0, 6) === "GIF87a" || b.toString("latin1", 0, 6) === "GIF89a")) return "image/gif";
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

const idParam = z.object({ id: z.string().uuid() });
const rfc5987 = (s: string) => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const fileOut = (f: typeof noteFiles.$inferSelect) => ({ id: f.id, name: f.name, kind: f.kind, size: f.sizeBytes });

/** Streams a note file: images inline with their real type, everything else as a download, always sandboxed. `scope` is the cache scope. */
export async function sendNoteFile(req: FastifyRequest, reply: FastifyReply, root: string, f: typeof noteFiles.$inferSelect, wantInline: boolean, scope: "private" | "no-store") {
  const file = path.resolve(root, f.storageKey);
  const st = await stat(file).catch(() => null);
  if (!st) { req.log.error({ id: f.id }, "note file missing on disk"); throw new ApiError(404, "not_found"); }
  const inline = f.kind === "image" && wantInline;
  return reply
    .header("content-type", inline ? f.mime : "application/octet-stream")
    .header("content-length", st.size)
    .header("x-content-type-options", "nosniff")
    .header("content-security-policy", "sandbox; default-src 'none'")
    .header("cache-control", scope === "private" ? "private, max-age=3600" : "no-store") // the bytes of a file id never change
    .header("content-disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${rfc5987(f.name)}`)
    .send(createReadStream(file));
}

/** Needs the `application/octet-stream` body parser that attachmentRoutes registers on the same instance: register after it. */
export function noteFileRoutes(app: FastifyInstance, o: { db: Db; config: Config; authenticate: any }) {
  const { db, config } = o;
  const root = path.resolve(config.DATA_DIR, "attachments");
  const pre = { preHandler: o.authenticate };

  app.post("/notes/nodes/:id/files", { ...pre, bodyLimit: config.MAX_ATTACHMENT_BYTES }, async (req, reply) => {
    const body = req.body as Readable;
    const { id: noteId } = idParam.parse(req.params);
    const name = z.string().trim().min(1).max(255).parse((req.query as { name?: string }).name).replace(/[\\/\u0000-\u001f]/g, "_");
    const access = await noteAccess(db, req.auth.userId, noteId);
    try {
      need(access, "owner", "editor");
      if (access!.kind !== "note" || access!.trashed) throw new ApiError(409, "trashed");
    } catch (e) { body.resume(); throw e; }

    const id = randomUUID(), key = `notes/${id}`, final = path.resolve(root, key), tmp = `${final}.${randomUUID()}.tmp`;
    await mkdir(path.dirname(final), { recursive: true });
    let n = 0, head = Buffer.alloc(0);
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        n += chunk.length;
        if (n > config.MAX_ATTACHMENT_BYTES) return cb(new ApiError(413, "too_large"));
        if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
        cb(null, chunk);
      },
    });
    try { await pipeline(body, meter, createWriteStream(tmp, { flags: "wx" })); }
    catch (e: any) {
      await rm(tmp, { force: true });
      if (e?.code === "ENOSPC") throw new ApiError(507, "storage_full");
      throw e;
    }
    if (n === 0) { await rm(tmp, { force: true }); throw new ApiError(422, "empty"); }
    await rename(tmp, final);
    const mime = sniffImage(head);
    // the row comes after the file: a crash in between leaves an orphan that sweepOrphans removes, never a row without bytes
    const [row] = await db.insert(noteFiles).values({ id, noteId, name, mime: mime ?? "application/octet-stream", kind: mime ? "image" : "file", sizeBytes: n, storageKey: key, createdBy: req.auth.userId }).returning();
    return reply.code(201).send(fileOut(row!));
  });

  // any member of the collection may read; strangers and trashed notes get 404
  app.get("/notes/files/:id", pre, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [f] = await db.select().from(noteFiles).where(eq(noteFiles.id, id));
    const access = f ? await noteAccess(db, req.auth.userId, f.noteId) : null;
    if (!f || !access || access.trashed) throw new ApiError(404, "not_found");
    return sendNoteFile(req, reply, root, f, (req.query as { download?: string }).download === undefined, "private");
  });
}
