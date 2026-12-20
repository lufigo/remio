import { inArray, sql, type SQL } from "drizzle-orm";
import { events, tasks } from "../../db/schema.js";
import { noteAccess, type Exec } from "../notes/access.js";
import { eventContentVisible } from "../calendar/privacy.js";

export type LinkType = "task" | "event" | "note";
export type LinkEnds = { sourceType: LinkType; sourceId: string; targetType: LinkType; targetId: string };

/**
 * SQL: the user sees this end of a link with its content (D-101). A task through its list, an event through its
 * calendar but not as busy time (role Busy, or someone else's private event or an override of one, D-091). Notes are left to seesNote.
 */
export const endVisible = (type: SQL | any, id: SQL | any, userId: string) => sql`(case ${type}
  when 'task' then exists (select 1 from tasks t join list_members m on m.list_id = t.list_id and m.user_id = ${userId} and m.deleted_at is null where t.id = ${id})
  when 'event' then exists (select 1 from events e join calendar_members m on m.calendar_id = e.calendar_id and m.user_id = ${userId} and m.deleted_at is null
    where e.id = ${id} and ${eventContentVisible(userId)})
  else true end)`;

export const endExists = (type: SQL | any, id: SQL | any) => sql`(case ${type}
  when 'task' then exists (select 1 from tasks where id = ${id})
  when 'event' then exists (select 1 from events where id = ${id})
  else exists (select 1 from note_nodes where id = ${id}) end)`;

export const noteExists = async (db: Exec, id: string) =>
  ((await db.execute(sql`select exists (select 1 from note_nodes where id = ${id}) as ok`)).rows[0] as { ok: boolean }).ok;

export const seesNote = async (db: Exec, userId: string, id: string) => {
  const a = await noteAccess(db, userId, id);
  return !!a && a.kind === "note";
};

/** Whether the user sees both ends; a note is checked through the notes module. */
export async function seesBoth(db: Exec, userId: string, e: LinkEnds) {
  for (const [type, id] of [[e.sourceType, e.sourceId], [e.targetType, e.targetId]] as const) {
    if (type === "note") { if (!(await seesNote(db, userId, id))) return false; continue; }
    const r = await db.execute(sql`select ${endVisible(type, sql`${id}::uuid`, userId)} as ok`);
    if (!(r.rows[0] as { ok: boolean }).ok) return false;
  }
  return true;
}

/** The lists and calendars of a link's ends, whose members are told about a change of the link. */
export async function endContainers(db: Exec, e: LinkEnds) {
  const ids = (t: LinkType) => [e.sourceType === t ? e.sourceId : null, e.targetType === t ? e.targetId : null].filter((x): x is string => !!x);
  const out = { lists: [] as string[], calendars: [] as string[] };
  if (ids("task").length) out.lists = (await db.select({ l: tasks.listId }).from(tasks).where(inArray(tasks.id, ids("task")))).map((r) => r.l);
  if (ids("event").length) out.calendars = (await db.select({ c: events.calendarId }).from(events).where(inArray(events.id, ids("event")))).map((r) => r.c);
  return out;
}

/**
 * New members see links they could not before: give the links of these records a new seq, so their next pull
 * sends them (like the records of a list or calendar a member joins).
 */
export async function bumpLinksOf(tx: Exec, recordIds: SQL) {
  // seq order must be commit order: every writer of seq takes this lock (engine.ts); re-taking it in the same transaction is free
  await tx.execute(sql`select pg_advisory_xact_lock(2)`);
  await tx.execute(sql`update links set seq = nextval('change_seq')
    where deleted_at is null and (source_id in (${recordIds}) or target_id in (${recordIds}))`);
}

