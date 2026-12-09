import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { noteCollections, noteMembers, noteNodes } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";

export type NoteRole = "owner" | "editor" | "viewer";
type Node = typeof noteNodes.$inferSelect;

/**
 * The one place that decides who may touch what (docs/NOTES.md). REST, WebSocket and later files all go through it.
 * A stranger gets 404, never 403, so nobody learns which ids exist. Stage 2 (sharing) only changes this file.
 */
export async function collectionRole(db: Pick<Db, "select">, userId: string, collectionId: string, deleted = false): Promise<NoteRole | null> {
  const [r] = await db.select({ role: noteMembers.role }).from(noteMembers)
    .innerJoin(noteCollections, eq(noteCollections.id, noteMembers.collectionId))
    .where(and(eq(noteMembers.collectionId, collectionId), eq(noteMembers.userId, userId), deleted ? undefined : isNull(noteCollections.deletedAt)));
  return r?.role ?? null;
}

export async function noteAccess(db: Pick<Db, "select">, userId: string, nodeId: string, o: { write?: boolean; deleted?: boolean } = {}) {
  const [node] = await db.select().from(noteNodes).where(and(eq(noteNodes.id, nodeId), o.deleted ? undefined : isNull(noteNodes.deletedAt)));
  const role = node && (await collectionRole(db, userId, node.collectionId, o.deleted));
  if (!node || !role || (o.write && role === "viewer")) throw new ApiError(404, "not_found");
  return { node: node as Node, role };
}

export async function collectionAccess(db: Pick<Db, "select">, userId: string, collectionId: string, o: { write?: boolean; owner?: boolean; deleted?: boolean } = {}) {
  const role = await collectionRole(db, userId, collectionId, o.deleted);
  if (!role || (o.write && role === "viewer") || (o.owner && role !== "owner")) throw new ApiError(404, "not_found");
  return role;
}
