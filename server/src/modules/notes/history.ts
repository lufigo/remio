import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import * as Y from "yjs";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { noteDocs, noteVersions, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { need, noteAccess } from "./access.js";
import { docJson, plainText } from "./text.js";
import type { LiveAccess } from "./ws.js";
import type { Exec } from "./access.js";

// Retention (D-062): everything for 24 h, then the newest of each day for 30 days, then the newest of each week for a year.
const DAY = 86_400_000, EVERY = 10 * 60_000, MAX_MANUAL = 50;

/** Ids of the automatic snapshots (newest first in `vs`) that retention drops. Manual ones are never passed in. */
export function expired(vs: { id: string; at: Date }[], now: Date) {
  const seen = new Set<string>(), drop: string[] = [];
  for (const v of vs) {
    const age = now.getTime() - v.at.getTime();
    if (age < DAY) continue;
    const bucket = age < 30 * DAY ? `d${Math.floor(v.at.getTime() / DAY)}` : age < 365 * DAY ? `w${Math.floor(v.at.getTime() / (7 * DAY))}` : null;
    if (bucket === null || seen.has(bucket)) drop.push(v.id); else seen.add(bucket);
  }
  return drop;
}

/** Called by the store of the live document: a snapshot when there is none yet, or the last is over 10 minutes old and the text changed since. */
export async function snapshotIfDue(db: Exec, noteId: string, state: Buffer, text: string, now = new Date()) {
  const [last] = await db.select({ at: noteVersions.createdAt, text: noteVersions.text }).from(noteVersions).where(eq(noteVersions.noteId, noteId)).orderBy(desc(noteVersions.createdAt)).limit(1);
  if (last && (now.getTime() - last.at.getTime() < EVERY || last.text === text)) return;
  await db.insert(noteVersions).values({ id: randomUUID(), noteId, state, text, reason: "auto" });
}

/** Retention for every note; one pass a day from the cleanup job. shortcut: reads all snapshot ids and times, fine for thousands of notes, batch by note when it is not. */
export async function pruneVersions(db: Db, now = new Date()) {
  const rows = (await db.execute(sql`select id, note_id, created_at from note_versions where reason <> 'manual' and created_at < ${new Date(now.getTime() - DAY).toISOString()}::timestamptz order by note_id, created_at desc`)).rows as { id: string; note_id: string; created_at: Date }[];
  const by = new Map<string, { id: string; at: Date }[]>();
  for (const r of rows) (by.get(r.note_id) ?? by.set(r.note_id, []).get(r.note_id)!).push({ id: r.id, at: new Date(r.created_at) });
  const drop = [...by.values()].flatMap((vs) => expired(vs, now));
  for (let i = 0; i < drop.length; i += 500) await db.execute(sql`delete from note_versions where id in (${sql.join(drop.slice(i, i + 500).map((x) => sql`${x}::uuid`), sql`, `)})`);
  return drop.length;
}

/** Puts a note back to a saved state. The state that was replaced stays reachable (and is not dropped as a duplicate of the last snapshot). */
export async function restoreVersion(db: Db, live: LiveAccess, v: { noteId: string; state: Buffer }, userId: string) {
  const before = await live.restore(v.noteId, v.state);
  const old = new Y.Doc();
  Y.applyUpdate(old, before);
  await db.insert(noteVersions).values({ id: randomUUID(), noteId: v.noteId, state: before, text: plainText(old), reason: "restore", createdBy: userId });
}

const uuid = z.string().uuid();

export function noteHistoryRoutes(app: FastifyInstance, o: { db: Db; authenticate: any; live: LiveAccess }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  /** A live note the user may read; `edit` also needs the right to change it. */
  async function noteOf(userId: string, id: string, edit: boolean) {
    const a = need(await noteAccess(db, userId, id), ...(edit ? (["owner", "editor"] as const) : (["owner", "editor", "viewer"] as const)));
    if (a.kind !== "note") throw new ApiError(409, "not_a_note");
    if (a.trashed) throw new ApiError(409, "trashed");
    return a;
  }
  async function versionOf(userId: string, id: string, edit: boolean) {
    const [v] = await db.select().from(noteVersions).where(eq(noteVersions.id, id));
    if (!v) throw new ApiError(404, "not_found");
    await noteOf(userId, v.noteId, edit);
    return v;
  }

  app.get("/notes/nodes/:id/versions", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await noteOf(req.auth.userId, id, true); // earlier states may hold what was removed before the note was shared: editors only
    const rows = await db.select({ id: noteVersions.id, reason: noteVersions.reason, at: noteVersions.createdAt, by: users.displayName }).from(noteVersions)
      .leftJoin(users, eq(users.id, noteVersions.createdBy)).where(eq(noteVersions.noteId, id)).orderBy(desc(noteVersions.createdAt)).limit(200);
    return rows.map((r) => ({ id: r.id, reason: r.reason, created_at: r.at.toISOString(), created_by: r.by }));
  });

  app.post("/notes/nodes/:id/versions", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await noteOf(req.auth.userId, id, true);
    const [{ n }] = (await db.execute(sql`select count(*)::int as n from note_versions where note_id = ${id} and reason = 'manual'`)).rows as [{ n: number }];
    if (n >= MAX_MANUAL) throw new ApiError(409, "limit");
    const [d] = await db.select({ state: noteDocs.state, text: noteDocs.text }).from(noteDocs).where(eq(noteDocs.noteId, id));
    if (!d) throw new ApiError(409, "empty");
    await db.insert(noteVersions).values({ id: randomUUID(), noteId: id, state: d.state, text: d.text, reason: "manual", createdBy: req.auth.userId });
    return reply.code(201).send();
  });

  /** The document of a version as ProseMirror JSON, for a read-only preview. */
  app.get("/notes/versions/:id", pre, async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const v = await versionOf(req.auth.userId, id, true);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, v.state);
    return { id: v.id, created_at: v.createdAt.toISOString(), doc: docJson(doc) };
  });

  app.post("/notes/versions/:id/restore", pre, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const v = await versionOf(req.auth.userId, id, true);
    await restoreVersion(db, o.live, v, req.auth.userId);
    return reply.code(204).send();
  });
}
