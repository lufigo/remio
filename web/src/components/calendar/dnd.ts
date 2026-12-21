import { addDays, daysBetween, type Occ } from "../../lib/calendar";

/** Dragging events, tasks of the layer (D-094) and dropping .ics files (D-093) on the calendar, through native drag and drop. */
export const TASK_MIME = "application/x-remio-task";

/** How far below the top of a dragged task the pointer held it, so a drop on the grid keeps the row under the pointer. */
export const grab = { y: 0 };

export const hasTask = (e: DragEvent) => !!e.dataTransfer?.types.includes(TASK_MIME);
/** The event being dragged to another day, and the day it was held at. */
export const EVENT_MIME = "application/x-remio-event";
export const dragged: { o: Occ | null; day: string } = { o: null, day: "" };
export function dragEvent(e: DragEvent, o: Occ, day: string) {
  dragged.o = o; dragged.day = day;
  e.dataTransfer?.setData(EVENT_MIME, o.key);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}
export const hasEvent = (e: DragEvent) => !!e.dataTransfer?.types.includes(EVENT_MIME);
/** New start and end of a drop on `day`: whole days, the times stay; null when nothing moves. */
export function droppedOn(o: Occ, held: string, day: string) {
  const n = daysBetween(held, day);
  return n ? { start: addDays(o.start.slice(0, 10), n) + o.start.slice(10), end: addDays(o.end.slice(0, 10), n) + o.end.slice(10) } : null;
}

export const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

/** The first calendar file among the dropped ones, by type or by name (Windows often sends no type). */
export function icsFile(e: DragEvent): File | null {
  for (const f of e.dataTransfer?.files ?? []) if (f.type === "text/calendar" || /\.ics$/i.test(f.name)) return f;
  return null;
}

/** "HH:MM" of a wall-clock offset in milliseconds, kept inside the day. */
export const hhmm = (ms: number) => {
  const m = Math.max(0, Math.min(23 * 60 + 45, Math.round(ms / 60000)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
