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

const RANK: Record<Role, number> = { owner: 3, editor: 2, viewer: 1 };
const best = (a: Role | null, b: Role | null) => (!a ? b : !b ? a : RANK[a] >= RANK[b] ? a : b);

/**
 * What the user may do with a node. `role` is the effective one (the higher of the collection membership and a share of this very
 * note) and governs the content; `memberRole` is the collection membership alone and governs the tree (create, move, delete).
 * `path` runs from the node up to the top of its collection. null: no such node for this user.
 */
export async function noteAccess(db: Exec, userId: string, nodeId: string) {
  const { rows } = await db.execute(sql`
    with recursive chain as (
      select n.id, n.parent_id, n.collection_id, n.kind, n.deleted_at, 0 as depth from note_nodes n where n.id = ${nodeId}
      union all
      select p.id, p.parent_id, p.collection_id, p.kind, p.deleted_at, chain.depth + 1 from note_nodes p join chain on p.id = chain.parent_id
    )
    select chain.id, chain.parent_id, chain.collection_id, chain.kind, chain.deleted_at is not null as deleted,
      m.role as member_role, s.role as share_role, c.deleted_at is not null as collection_deleted
    from chain
    join note_collections c on c.id = chain.collection_id
    left join note_members m on m.collection_id = c.id and m.user_id = ${userId}
    left join note_shares s on s.note_id = chain.id and s.user_id = ${userId}
    order by chain.depth`);
  const chain = rows as { id: string; parent_id: string | null; collection_id: string; kind: "folder" | "note"; deleted: boolean; member_role: Role | null; share_role: Role | null; collection_deleted: boolean }[];
  const node = chain[0];
  const role = node ? best(node.member_role, node.share_role) : null;
  if (!node || !role) return null;
  return {
    role, memberRole: node.member_role, shareRole: node.share_role,
    kind: node.kind, parentId: node.parent_id, collectionId: node.collection_id,
    deleted: node.deleted, // in the trash itself
    trashed: node.collection_deleted || chain.some((n) => n.deleted), // itself or anything above
    path: chain.map((n) => n.id),
  };
}

/** A link is the authority of the editor who made it: when that editor loses the right to share (removed, made a reader), their links in the collection stop working. */
export async function revokeLinksOf(tx: Exec, collectionId: string, userId: string) {
  await tx.execute(sql`update note_links set revoked_at = now() where revoked_at is null and created_by = ${userId}
    and node_id in (select id from note_nodes where collection_id = ${collectionId})`);
}

/** After a move into another collection: links made by someone who may not share there are revoked, for the moved node and everything under it. */
export async function revokeLinksAfterMove(tx: Exec, nodeId: string, collectionId: string) {
  await tx.execute(sql`
    with recursive sub as (select id from note_nodes where id = ${nodeId} union all select c.id from note_nodes c join sub on c.parent_id = sub.id)
    update note_links set revoked_at = now() where revoked_at is null and node_id in (select id from sub)
      and created_by not in (select user_id from note_members where collection_id = ${collectionId} and role in ('owner', 'editor'))`);
}

/** For tree operations (create, rename, move, delete): only a collection member counts, a share of one note does not. 403 for a sharee. */
export function needMember<T extends { memberRole: Role | null }>(access: T | null, ...roles: Role[]): T {
  if (!access) throw new ApiError(404, "not_found");
  if (!access.memberRole || !roles.includes(access.memberRole)) throw new ApiError(403, "forbidden");
  return access;
}

/** 404 for strangers (no hint that the id exists), 403 for a member without the needed role. */
export function need<T extends { role: Role }>(access: T | null, ...roles: Role[]): T {
  if (!access) throw new ApiError(404, "not_found");
  if (!roles.includes(access.role)) throw new ApiError(403, "forbidden");
  return access;
}
