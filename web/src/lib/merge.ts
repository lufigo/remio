import { cmp } from "./hlc";

export type Entity = "list" | "list_member" | "tag" | "task" | "task_tag" | "completion" | "attachment"
  | "calendar" | "calendar_member" | "event" | "event_alarm" | "event_attendee" | "event_guest" | "link";
export type Rec = {
  entity: Entity; id: string; list_id: string; seq: number;
  fields: Record<string, { v: unknown; hlc: string }>; deleted: string | null; restored?: string | null;
  /** Role Busy or someone else's private event (D-091): times only, read-only. */
  busy?: boolean;
};

/** D-042: in the trash while the delete is newer than the last restore. */
export const isDeleted = (r: Pick<Rec, "deleted" | "restored">) => !!r.deleted && (!r.restored || cmp(r.deleted, r.restored) > 0);

const newer = (a: string | null | undefined, b: string | null | undefined) => (!a ? (b ?? null) : !b ? a : cmp(a, b) > 0 ? a : b);

/** Per-field last-write-wins, delete and restore as two newest-wins registers: the same rule as the server, so a stale pull never undoes a newer local change. */
export function mergeRec(existing: Rec | undefined, incoming: Rec): Rec {
  if (!existing) return structuredClone(incoming);
  // a role lowered to Busy: what the member could read before must not linger on the screen
  if (incoming.busy && !existing.busy && incoming.seq >= existing.seq) existing = { ...existing, fields: {} };
  const fields = { ...existing.fields };
  for (const [n, f] of Object.entries(incoming.fields)) {
    if (!fields[n] || cmp(f.hlc, fields[n].hlc) > 0) fields[n] = { ...f };
  }
  const deleted = newer(existing.deleted, incoming.deleted), restored = newer(existing.restored, incoming.restored);
  return { ...existing, fields, deleted, restored, seq: Math.max(existing.seq, incoming.seq), ...(incoming.seq >= existing.seq && incoming.seq > 0 ? { busy: incoming.busy } : {}) };
}
