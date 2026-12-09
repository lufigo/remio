import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { noteCollections, noteMembers } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";

// The only place that decides who may touch what in notes. Single-note sharing (stage 2) extends these two.
export type Role = "owner" | "editor" | "viewer";
export type Exec = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function collectionAccess(db: Exec, userId: string, collectionId: string) {
  const [r] = await db.select({ role: noteMembers.role, deletedAt: noteCollections.deletedAt }).from(noteMembers)
    .innerJoin(noteCollections, eq(noteCollections.id, noteMembers.collectionId))
    .where(and(eq(noteMembers.collectionId, collectionId), eq(noteMembers.userId, userId)));
  return r ? { role: r.role, trashed: r.deletedAt !== null } : null;
}

/** `path` runs from the node up to the top of its collection. null: no such node for this user. */
export async function noteAccess(db: Exec, userId: string, nodeId: string) {
  const { rows } = await db.execute(sql`
    with recursive chain as (
      select n.id, n.parent_id, n.collection_id, n.kind, n.deleted_at, 0 as depth from note_nodes n where n.id = ${nodeId}
      union all
      select p.id, p.parent_id, p.collection_id, p.kind, p.deleted_at, chain.depth + 1 from note_nodes p join chain on p.id = chain.parent_id
    )
    select chain.id, chain.parent_id, chain.collection_id, chain.kind, chain.deleted_at is not null as deleted,
      m.role, c.deleted_at is not null as collection_deleted
    from chain
    join note_collections c on c.id = chain.collection_id
    join note_members m on m.collection_id = c.id and m.user_id = ${userId}
    order by chain.depth`);
  const chain = rows as { id: string; parent_id: string | null; collection_id: string; kind: "folder" | "note"; deleted: boolean; role: Role; collection_deleted: boolean }[];
  const node = chain[0];
  if (!node) return null;
  return {
    role: node.role, kind: node.kind, parentId: node.parent_id, collectionId: node.collection_id,
    deleted: node.deleted, // in the trash itself
    trashed: node.collection_deleted || chain.some((n) => n.deleted), // itself or anything above
    path: chain.map((n) => n.id),
  };
}

/** 404 for strangers (no hint that the id exists), 403 for a member without the needed role. */
export function need<T extends { role: Role }>(access: T | null, ...roles: Role[]): T {
  if (!access) throw new ApiError(404, "not_found");
  if (!roles.includes(access.role)) throw new ApiError(403, "forbidden");
  return access;
}
