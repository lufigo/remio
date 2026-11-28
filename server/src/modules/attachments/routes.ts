import { and, eq, isNull, sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { attachments, listMembers } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import type { Notifier } from "../sync/notifier.js";

const params = z.object({ attachmentId: z.string().uuid() });
const rfc5987 = (s: string) => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function attachmentRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any }) {
  const { db, config } = o;
  const root = path.resolve(config.DATA_DIR, "attachments");
  // raw body as a stream: never buffered in memory
  app.addContentTypeParser("application/octet-stream", (_req, payload, done) => done(null, payload));

  const filePath = (key: string) => {
    const p = path.resolve(root, key);
    if (!p.startsWith(root + path.sep)) throw new Error("storage_key escapes the storage root");
    return p;
  };
  // 404 for non-members too, so existence of an id is not revealed
  const load = async (id: string, userId: string) => {
    const [r] = await db.select({ a: attachments }).from(attachments)
      .innerJoin(listMembers, and(eq(listMembers.listId, attachments.listId), eq(listMembers.userId, userId), isNull(listMembers.deletedAt)))
      .where(and(eq(attachments.id, id), isNull(attachments.deletedAt)));
    if (!r) throw new ApiError(404, "not_found");
    return r.a;
  };

  app.put("/attachments/:attachmentId", { preHandler: o.authenticate, bodyLimit: config.MAX_ATTACHMENT_BYTES }, async (req, reply) => {
    const body = req.body as Readable;
    let att;
    try { att = await load(params.parse(req.params).attachmentId, req.auth.userId); } catch (e) { body.resume(); throw e; }
    if (att.status === "uploaded") { body.resume(); return reply.code(204).send(); } // retry after a lost response

    const final = filePath(att.storageKey);
    const tmp = `${final}.${randomUUID()}.tmp`;
    await mkdir(path.dirname(final), { recursive: true });
    const hash = createHash("sha256");
    let n = 0;
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        n += chunk.length;
        // hard cap (also covers chunked bodies without content-length): abort, the connection is dropped
        if (n > config.MAX_ATTACHMENT_BYTES) return cb(new ApiError(413, "too_large"));
        // beyond the declared size: keep draining (so the 422 can be delivered) but store nothing
        if (n > att.sizeBytes) return cb();
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(body, meter, createWriteStream(tmp, { flags: "wx" }));
    } catch (e: any) {
      await rm(tmp, { force: true });
      if (e?.code === "ENOSPC") throw new ApiError(507, "storage_full"); // sync keeps working
      throw e;
    }
    if (n !== att.sizeBytes) { await rm(tmp, { force: true }); throw new ApiError(422, "size_mismatch"); }
    if (hash.digest("hex") !== att.sha256) { await rm(tmp, { force: true }); throw new ApiError(422, "checksum_mismatch"); }
    await rename(tmp, final);

    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      await tx.update(attachments)
        .set({
          status: "uploaded", seq: sql`nextval('change_seq')`, updatedAt: new Date(),
          hlc: sql`${attachments.hlc} || ${JSON.stringify({ status: serverHlc() })}::jsonb`,
        })
        .where(eq(attachments.id, att.id));
    });
    void o.notifier.afterWrite({ listIds: [att.listId], origin: req.auth.deviceId })
      .catch((e) => req.log.warn({ err: e.message }, "notify failed"));
    return reply.code(204).send();
  });

  app.get("/attachments/:attachmentId", { preHandler: o.authenticate }, async (req, reply) => {
    const att = await load(params.parse(req.params).attachmentId, req.auth.userId);
    if (att.status !== "uploaded") throw new ApiError(404, "not_found");
    const file = filePath(att.storageKey);
    const st = await stat(file).catch(() => null);
    if (!st) { req.log.error({ id: att.id }, "attachment file missing on disk"); throw new ApiError(404, "not_found"); }
    // never serve the client-supplied mime type: no script execution from our origin
    return reply
      .header("content-type", "application/octet-stream")
      .header("content-length", st.size)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .header("content-disposition", `attachment; filename*=UTF-8''${rfc5987(att.filename)}`)
      .send(createReadStream(file));
  });
}
