import { generateKeyBetween } from "fractional-indexing";

export type Coll = { id: string; name: string; color: string | null; icon: string | null; position: string; role: "owner" | "editor" | "viewer" };
export type NNode = { id: string; collection_id: string; parent_id: string | null; kind: "folder" | "note"; title: string; icon: string | null; color?: string | null; position: string; template?: boolean };

export type SharedNote = { id: string; title: string; icon: string | null; role: "editor" | "viewer"; shared_by: string; updated_at: string };
export type LinkRow = { id: string; created_at: string; expires_at: string | null; has_password: boolean };
export type Person = { user_id: string; display_name: string; role: "owner" | "editor" | "viewer" };
export type NoteComment = {
  id: string; parent_id: string | null; author_id: string | null; author: string | null; body: string; quote: string;
  anchor: { from: string; to: string } | null; created_at: string; resolved_at: string | null;
};
export type ShareTarget = { kind: "collection" | "folder" | "note"; id: string };

export const bySibling = (a: { position: string; id: string }, b: { position: string; id: string }) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1;

/** True when `id` is `ancestor` itself or sits anywhere below it. */
export function descendsFrom(nodes: NNode[], id: string | null, ancestor: string): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (let at = id, guard = 0; at && guard < 10_000; at = byId.get(at)?.parent_id ?? null, guard++) if (at === ancestor) return true;
  return false;
}

/** Key that sorts at `index` among the siblings (which must not contain the node being placed). */
export function positionAt(siblings: { position: string }[], index: number) {
  const a = siblings[index - 1]?.position ?? null, b = siblings[index]?.position ?? null;
  try { return generateKeyBetween(a, b); } catch { return `${a ?? "a"}V`; } // equal keys from concurrent inserts, as in the task store
}
