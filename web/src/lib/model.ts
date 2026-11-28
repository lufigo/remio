import type { Rec } from "./merge";

export type Task = {
  id: string; listId: string; title: string; notes: string; remindDate: string | null; remindTime: string | null;
  urgent: boolean; flagged: boolean; priority: number; completedAt: string | null; position: string;
  parentId: string | null; recurring: boolean;
};
export type TagT = { id: string; listId: string; name: string; key: string };
export type ListT = { id: string; name: string; color: string | null; position: string };
export type Smart = "today" | "scheduled" | "all" | "urgent" | "done";
export const SMART: Smart[] = ["today", "scheduled", "all", "urgent", "done"];

const v = (r: Rec, n: string) => r.fields[n]?.v;
const str = (r: Rec, n: string) => (typeof v(r, n) === "string" ? (v(r, n) as string) : null);

export const toTask = (r: Rec): Task => ({
  id: r.id, listId: r.list_id, title: str(r, "title") ?? "", notes: str(r, "notes") ?? "",
  remindDate: str(r, "remind_date"), remindTime: str(r, "remind_time"),
  urgent: v(r, "urgent") === true, flagged: v(r, "flagged") === true,
  priority: typeof v(r, "priority") === "number" ? (v(r, "priority") as number) : 0,
  completedAt: str(r, "completed_at"), position: str(r, "position") ?? "", parentId: str(r, "parent_id"),
  recurring: v(r, "repeat_rule") != null,
});
export const toTag = (r: Rec): TagT => { const name = str(r, "name") ?? ""; return { id: r.id, listId: r.list_id, name, key: name.toLowerCase() }; };
export const toList = (r: Rec): ListT => ({ id: r.id, name: str(r, "name") ?? "", color: str(r, "color"), position: str(r, "position") ?? "" });

export const byPosition = <T extends { position: string; id: string }>(a: T, b: T) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1;

/** Smart lists are computed on the client from local data (DATA-MODEL.md). Subtasks are shown under their parent, not here. */
export function inSmart(t: Task, kind: Smart, today: string): boolean {
  if (kind === "done") return t.completedAt != null;
  if (t.completedAt != null) return false;
  if (kind === "today") return t.remindDate != null && t.remindDate <= today;
  if (kind === "scheduled") return t.remindDate != null;
  if (kind === "urgent") return t.urgent;
  return true;
}
