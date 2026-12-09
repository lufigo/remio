import { and, eq, isNull, sql } from "drizzle-orm";
import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import path from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as Y from "yjs";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { appSettings, noteDocs, noteFiles, noteLinks } from "../../db/schema.js";
import { cookie, parseCookies } from "../../lib/cookies.js";
import { ApiError } from "../../lib/errors.js";
import { needMember, noteAccess } from "./access.js";
import { sendNoteFile } from "./files.js";
import { docJson } from "./text.js";

const uuid = z.string().uuid();
const TOKEN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const COOKIE_TTL_S = 8 * 3600;
const MAX_FOLDER_NODES = 2000; // a public folder shows at most this many items
const MAX_WRONG = 10, LOCK_MS = 15 * 60_000; // wrong passwords per link before it refuses for a while, whoever asks
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const b64 = (b: Buffer) => b.toString("base64url");

const hashPassword = (pw: string) => new Promise<string>((ok, no) => {
  const salt = randomBytes(16);
  scrypt(pw, salt, 32, (e, key) => (e ? no(e) : ok(`${salt.toString("hex")}:${key.toString("hex")}`)));
});
const checkPassword = (pw: string, stored: string) => new Promise<boolean>((ok) => {
  const [salt, hash] = stored.split(":");
  scrypt(pw, Buffer.from(salt!, "hex"), 32, (e, key) => ok(!e && timingSafeEqual(key, Buffer.from(hash!, "hex"))));
});

export async function linksEnabled(db: Db) {
  const [r] = await db.select().from(appSettings).where(eq(appSettings.key, "public_links"));
  return r?.value !== "off";
}

/** Whether notes may show other sites in a frame (D-062). Rendering is the browser's, so this only tells the clients. */
export async function embedsEnabled(db: Db) {
  const [r] = await db.select().from(appSettings).where(eq(appSettings.key, "note_embeds"));
  return r?.value !== "off";
}

const createBody = z.strictObject({
  password: z.string().min(8).max(200).optional(),
  expires_at: z.string().datetime().optional(),
});

/**
 * Public read-only links (D-061). Every invalid, revoked, expired, disabled or unknown link answers the same 404, so nothing
 * tells a guesser that a token once existed. The token is shown once, only its hash is stored.
 */
export function noteLinkRoutes(app: FastifyInstance, o: { db: Db; config: Config; authenticate: any }) {
  const { db, config } = o;
  const pre = { preHandler: o.authenticate };
  const root = path.resolve(config.DATA_DIR, "attachments");
  const secure = new URL(config.PUBLIC_URL).protocol === "https:";
  const adminOnly = { preHandler: [o.authenticate, async (req: any) => { if (req.auth.role !== "admin") throw new ApiError(403, "forbidden"); }] };
  const out = (l: typeof noteLinks.$inferSelect) => ({ id: l.id, created_at: l.createdAt.toISOString(), expires_at: l.expiresAt?.toISOString() ?? null, has_password: l.passwordHash !== null });

  // ---- managing links (signed in: owner and editor of the collection; a sharee of a single note may not) ----
  app.get("/notes/nodes/:id/links", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    needMember(await noteAccess(db, req.auth.userId, id), "owner", "editor");
    const rows = await db.select().from(noteLinks).where(and(eq(noteLinks.nodeId, id), isNull(noteLinks.revokedAt))).orderBy(noteLinks.createdAt);
    return rows.map(out);
  });

  app.post("/notes/nodes/:id/links", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = createBody.parse(req.body ?? {});
    const a = needMember(await noteAccess(db, req.auth.userId, id), "owner", "editor");
    if (a.trashed) throw new ApiError(409, "trashed");
    if (!(await linksEnabled(db))) throw new ApiError(409, "links_disabled");
    const expiresAt = b.expires_at ? new Date(b.expires_at) : null;
    if (expiresAt && expiresAt.getTime() <= Date.now()) throw new ApiError(422, "expired");
    const token = b64(randomBytes(32));
    const [row] = await db.insert(noteLinks).values({
      id: randomUUID(), nodeId: id, tokenHash: sha(token), passwordHash: b.password ? await hashPassword(b.password) : null, expiresAt, createdBy: req.auth.userId,
    }).returning();
    return reply.code(201).send({ ...out(row!), token, path: `/p/${token}` });
  });

  async function revoke(id: string) { await db.update(noteLinks).set({ revokedAt: new Date() }).where(and(eq(noteLinks.id, id), isNull(noteLinks.revokedAt))); }

  // the author, the owner of the collection and an admin may revoke
  app.delete("/notes/links/:id", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const [l] = await db.select().from(noteLinks).where(eq(noteLinks.id, id));
    if (!l) throw new ApiError(404, "not_found");
    if (req.auth.role !== "admin") {
      const a = needMember(await noteAccess(db, req.auth.userId, l.nodeId), "owner", "editor");
      if (a.memberRole !== "owner" && l.createdBy !== req.auth.userId) throw new ApiError(403, "forbidden");
    }
    await revoke(id);
    return reply.code(204).send();
  });

  // ---- admin: overview and the switch ----
  app.get("/admin/note-links", adminOnly, async () => {
    const { rows } = await db.execute(sql`
      select l.id, l.node_id, n.title, n.kind, c.name as collection, u.display_name as created_by, l.created_at, l.expires_at, l.password_hash is not null as has_password
      from note_links l join note_nodes n on n.id = l.node_id join note_collections c on c.id = n.collection_id join users u on u.id = l.created_by
      where l.revoked_at is null order by l.created_at desc`);
    return { enabled: await linksEnabled(db), links: rows };
  });
  app.put("/admin/note-links/enabled", adminOnly, async (req) => {
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(req.body);
    await db.insert(appSettings).values({ key: "public_links", value: enabled ? "on" : "off" }).onConflictDoUpdate({ target: appSettings.key, set: { value: enabled ? "on" : "off" } });
    return { enabled };
  });
  app.get("/admin/note-embeds", adminOnly, async () => ({ enabled: await embedsEnabled(db) }));
  app.put("/admin/note-embeds", adminOnly, async (req) => {
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(req.body);
    await db.insert(appSettings).values({ key: "note_embeds", value: enabled ? "on" : "off" }).onConflictDoUpdate({ target: appSettings.key, set: { value: enabled ? "on" : "off" } });
    return { enabled };
  });
  app.delete("/admin/note-links/:id", adminOnly, async (req, reply) => {
    await revoke(z.object({ id: uuid }).parse(req.params).id);
    return reply.code(204).send();
  });

  // ---- public reading (no account) ----
  const sign = (linkId: string, exp: number, pw: string) => b64(createHmac("sha256", config.TOKEN_SIGNING_KEY).update(`pl:${linkId}:${exp}:${pw}`).digest());
  const cname = (linkId: string) => `remio_pl_${linkId.slice(0, 8)}`;
  const unlocked = (req: FastifyRequest, l: typeof noteLinks.$inferSelect) => {
    const v = parseCookies(req.headers.cookie)[cname(l.id)];
    const [id, exp, sig] = (v ?? "").split(".");
    if (!id || !exp || !sig || id !== l.id || Number(exp) < Date.now() / 1000) return false;
    const want = Buffer.from(sign(l.id, Number(exp), l.passwordHash!)), got = Buffer.from(sig);
    return want.length === got.length && timingSafeEqual(want, got);
  };

  /** The link behind a token, or the one uniform 404. A password link without its cookie answers 401 (only for a real live link). */
  async function resolve(req: FastifyRequest, token: string, needPassword = true) {
    const gone = new ApiError(404, "not_found");
    if (!TOKEN.test(token) || !(await linksEnabled(db))) throw gone;
    const { rows } = await db.execute(sql`
      with recursive up as (
        select n.id, n.parent_id, n.deleted_at from note_nodes n join note_links l on l.node_id = n.id where l.token_hash = ${sha(token)}
        union all select p.id, p.parent_id, p.deleted_at from note_nodes p join up on p.id = up.parent_id)
      select l.id, (select count(*) from up where deleted_at is not null)::int as trashed, c.deleted_at is not null as collection_gone, u.status
      from note_links l join note_nodes n on n.id = l.node_id join note_collections c on c.id = n.collection_id join users u on u.id = l.created_by
      where l.token_hash = ${sha(token)} and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())`);
    const r = rows[0] as { id: string; trashed: number; collection_gone: boolean; status: string } | undefined;
    if (!r || r.trashed > 0 || r.collection_gone || r.status !== "active") throw gone;
    const [l] = await db.select().from(noteLinks).where(eq(noteLinks.id, r.id));
    if (needPassword && l!.passwordHash && !unlocked(req, l!)) throw new ApiError(401, "password_required");
    return l!;
  }

  /** Live nodes at or below the link's node (a trashed folder hides what is under it). */
  async function reach(nodeId: string) {
    const { rows } = await db.execute(sql`
      with recursive down as (
        select id, parent_id, kind, title, icon, position from note_nodes where id = ${nodeId} and deleted_at is null
        union all select n.id, n.parent_id, n.kind, n.title, n.icon, n.position from note_nodes n join down on n.parent_id = down.id where n.deleted_at is null)
      select * from down`);
    return rows.slice(0, MAX_FOLDER_NODES) as { id: string; parent_id: string | null; kind: "folder" | "note"; title: string; icon: string | null; position: string }[];
  }

  // decoding a Yjs state is the costly part of a public read, and pages refresh every 30 s: keep the JSON until the note is saved again
  // (shortcut: per process and size-capped by count, move to a shared cache if the server ever runs in several processes)
  const docCache = new Map<string, { at: number; doc: object }>();
  async function noteBody(n: { id: string; title: string; icon: string | null }) {
    const [d] = await db.select({ state: noteDocs.state, at: noteDocs.updatedAt }).from(noteDocs).where(eq(noteDocs.noteId, n.id));
    const at = d?.at.getTime() ?? 0;
    let doc = docCache.get(n.id)?.at === at ? docCache.get(n.id)!.doc : undefined;
    if (!doc) {
      const y = new Y.Doc();
      if (d) Y.applyUpdate(y, new Uint8Array(d.state));
      doc = docJson(y);
      docCache.delete(n.id);
      docCache.set(n.id, { at, doc });
      if (docCache.size > 200) docCache.delete(docCache.keys().next().value!);
    }
    const files = await db.select().from(noteFiles).where(eq(noteFiles.noteId, n.id));
    return { id: n.id, title: n.title, icon: n.icon, doc, files: files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, size: f.sizeBytes })) };
  }

  // per client address; unlock doubles as the brute-force guard for passwords (shortcut: no per-link lockout, add if a botnet shows up)
  const tight = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const noStore = { onSend: async (_req: unknown, reply: any) => { reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer").header("x-robots-tag", "noindex, nofollow"); } };
  const wrong = new Map<string, { n: number; until: number }>();
  const tokenParam = z.object({ token: z.string().max(100) });

  app.post("/public/notes/:token/unlock", { ...tight(config.AUTH_RATE_LIMIT_MAX), ...noStore }, async (req, reply) => {
    const { token } = tokenParam.parse(req.params);
    const { password } = z.strictObject({ password: z.string().max(200) }).parse(req.body);
    const l = await resolve(req, token, false);
    if (!l.passwordHash) return reply.code(204).send();
    // the per-address limit does not stop many addresses, so the link itself counts wrong guesses too (in memory: a restart clears it)
    const miss = wrong.get(l.id);
    if (miss && miss.until > Date.now() && miss.n >= MAX_WRONG) throw new ApiError(429, "too_many");
    if (!(await checkPassword(password, l.passwordHash))) {
      const live = miss && miss.until > Date.now() ? miss : { n: 0, until: Date.now() + LOCK_MS };
      live.n++;
      wrong.set(l.id, live);
      if (wrong.size > 5000) wrong.delete(wrong.keys().next().value!);
      throw new ApiError(403, "bad_password");
    }
    wrong.delete(l.id);
    const exp = Math.floor(Date.now() / 1000) + COOKIE_TTL_S;
    return reply.header("set-cookie", cookie(cname(l.id), `${l.id}.${exp}.${sign(l.id, exp, l.passwordHash)}`, { maxAge: COOKIE_TTL_S, path: "/api/v1/public/notes", sameSite: "Strict", secure })).code(204).send();
  });

  app.get("/public/notes/:token", { ...tight(config.AUTH_RATE_LIMIT_MAX * 6), ...noStore }, async (req) => {
    const l = await resolve(req, tokenParam.parse(req.params).token);
    const nodes = await reach(l.nodeId);
    const top = nodes.find((n) => n.id === l.nodeId);
    if (!top) throw new ApiError(404, "not_found");
    if (top.kind === "note") return { kind: "note", ...(await noteBody(top)) };
    return { kind: "folder", id: top.id, title: top.title, icon: top.icon, nodes: nodes.filter((n) => n.id !== top.id).map((n) => ({ id: n.id, parent_id: n.parent_id, kind: n.kind, title: n.title, icon: n.icon, position: n.position })) };
  });

  app.get("/public/notes/:token/nodes/:nodeId", { ...tight(config.AUTH_RATE_LIMIT_MAX * 6), ...noStore }, async (req) => {
    const { token, nodeId } = z.object({ token: z.string().max(100), nodeId: uuid }).parse(req.params);
    const l = await resolve(req, token);
    const n = (await reach(l.nodeId)).find((x) => x.id === nodeId);
    if (!n || n.kind !== "note") throw new ApiError(404, "not_found");
    return noteBody(n);
  });

  app.get("/public/notes/:token/files/:fileId", { ...tight(config.AUTH_RATE_LIMIT_MAX * 12), ...noStore }, async (req, reply) => {
    const { token, fileId } = z.object({ token: z.string().max(100), fileId: uuid }).parse(req.params);
    const l = await resolve(req, token);
    const [f] = await db.select().from(noteFiles).where(eq(noteFiles.id, fileId));
    if (!f || !(await reach(l.nodeId)).some((n) => n.id === f.noteId)) throw new ApiError(404, "not_found");
    return sendNoteFile(req, reply, root, f, (req.query as { download?: string }).download === undefined, "no-store");
  });
}
