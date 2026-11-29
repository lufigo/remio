import type { Rec } from "./merge";
import { parseRule, type RepeatRule } from "./recurrence";

export type Task = {
  id: string; listId: string; title: string; notes: string; remindDate: string | null; remindTime: string | null;
  urgent: boolean; flagged: boolean; priority: number; earlyOffset: number | null; completedAt: string | null; position: string;
  parentId: string | null; recurring: boolean; rule: RepeatRule | null; assigneeId: string | null;
};
export type AttachmentT = { id: string; taskId: string; filename: string; size: number; uploaded: boolean };
export type Member = { user_id: string; display_name: string; role: "owner" | "member" };
export const MAX_UPLOAD = 25 * 1024 * 1024; // D-008; the server enforces its own MAX_ATTACHMENT_BYTES
export type TagT = { id: string; listId: string; name: string; key: string; color: string | null };
export type ListT = { id: string; name: string; color: string | null; icon: string | null; position: string };
export const COLORS = ["#0a84ff", "#34c759", "#ff9f0a", "#ff375f", "#af52de", "#5e5ce6", "#64d2ff", "#8e8e93"];
export const ICONS = ["🏠", "🛒", "💼", "🎬", "✈️", "🎁", "📚", "💡", "🧺", "🍳", "🐾", "🏃"];
export type Smart = "today" | "scheduled" | "all" | "urgent" | "done";
export const SMART: Smart[] = ["today", "scheduled", "all", "urgent", "done"];
export const SMART_COLOR: Record<Smart, string> = { today: "#0071e3", scheduled: "#b3261e", all: "#3a3a3c", urgent: "#d92b50", done: "#6b7785" };

const v = (r: Rec, n: string) => r.fields[n]?.v;
const str = (r: Rec, n: string) => (typeof v(r, n) === "string" ? (v(r, n) as string) : null);

export const toTask = (r: Rec): Task => ({
  id: r.id, listId: r.list_id, title: str(r, "title") ?? "", notes: str(r, "notes") ?? "",
  remindDate: str(r, "remind_date"), remindTime: str(r, "remind_time"),
  urgent: v(r, "urgent") === true, flagged: v(r, "flagged") === true,
  priority: typeof v(r, "priority") === "number" ? (v(r, "priority") as number) : 0,
  earlyOffset: typeof v(r, "early_offset_min") === "number" ? (v(r, "early_offset_min") as number) : null,
  completedAt: str(r, "completed_at"), position: str(r, "position") ?? "", parentId: str(r, "parent_id"),
  recurring: v(r, "repeat_rule") != null, rule: parseRule(v(r, "repeat_rule")), assigneeId: str(r, "assignee_id"),
});
export const toAttachment = (r: Rec): AttachmentT => ({
  id: r.id, taskId: str(r, "task_id") ?? "", filename: str(r, "filename") ?? "",
  size: typeof v(r, "size_bytes") === "number" ? (v(r, "size_bytes") as number) : 0, uploaded: str(r, "status") === "uploaded",
});
export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} kB` : `${(n / 1048576).toFixed(1)} MB`);
export const toTag = (r: Rec): TagT => { const name = str(r, "name") ?? ""; return { id: r.id, listId: r.list_id, name, key: name.toLowerCase(), color: str(r, "color") }; };
export const toList = (r: Rec): ListT => ({ id: r.id, name: str(r, "name") ?? "", color: str(r, "color"), icon: str(r, "icon"), position: str(r, "position") ?? "" });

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
