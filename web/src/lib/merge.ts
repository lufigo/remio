import { cmp } from "./hlc";

export type Entity = "list" | "list_member" | "tag" | "task" | "task_tag" | "completion" | "attachment";
export type Rec = {
  entity: Entity; id: string; list_id: string; seq: number;
  fields: Record<string, { v: unknown; hlc: string }>; deleted: string | null;
};

/** Per-field last-write-wins, delete is final: the same rule as the server, so a stale pull never undoes a newer local edit. */
export function mergeRec(existing: Rec | undefined, incoming: Rec): Rec {
  if (!existing) return structuredClone(incoming);
  const fields = { ...existing.fields };
  for (const [n, f] of Object.entries(incoming.fields)) {
    if (!fields[n] || cmp(f.hlc, fields[n].hlc) > 0) fields[n] = { ...f };
  }
  const deleted = !existing.deleted ? incoming.deleted : !incoming.deleted ? existing.deleted
    : cmp(incoming.deleted, existing.deleted) > 0 ? incoming.deleted : existing.deleted;
  return { ...existing, fields, deleted, seq: Math.max(existing.seq, incoming.seq) };
}
