import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/index.js";
import { davNames, tags, tasks, taskTags } from "../../db/schema.js";
import { pushAtomic, type Change, type Ctx } from "../sync/engine.js";
import type { DavAuth } from "./auth.js";
import { etagMatches, type Cond } from "./events.js";
import {
  escapeText, formatDuration, IcalError, parse, parseDuration, parseWhen, prop, props, unescapeText, utcStamp, write, type Comp,
} from "./ical.js";
import { advance, fromRrule, parseRule, toRrule } from "./recurrence.js";
import { DavError, hlcAfter, namesOf, type TaskColl } from "./store.js";
import { CALDAV, davError, href } from "./xml.js";

/**
 * Tasks as VTODO objects of the CalDAV server (D-105). The task's date and time are floating (D-009), as DUE and
 * DTSTART without a zone; a reminder becomes a VALARM relative to them. What VTODO cannot carry (attachments,
 * assignee) stays as it is; flagged and urgent travel as X-REMIO- properties and only change when the app sends
 * them back. Completing a recurring task completes the occurrence and moves the task on, as in the apps.
 */
type Task = typeof tasks.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNTITLED = { cs: "Bez názvu", en: "Untitled" } as const;
const PRIORITY_OUT: Record<number, number> = { 3: 1, 2: 5, 1: 9 };
/** The zone a UTC time from an app is read in: tasks have no zone of their own. */
const zoneOf = (a: DavAuth) => (a.locale === "cs" ? "Europe/Prague" : "UTC");

function localParts(d: Date, zone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const basic = (date: string) => date.replace(/-/g, "");

export async function taskEtag(db: Pick<Db, "execute">, c: TaskColl, id: string): Promise<string | null> {
  const [r] = (await db.execute(sql`select t.seq, t.deleted_at is null as live,
      (select max(seq) from task_tags where task_id = t.id) as tt, (select max(seq) from tags where list_id = ${c.id}) as tg
    from tasks t where t.id = ${id} and t.list_id = ${c.id}`)).rows as { seq: string; live: boolean; tt: string | null; tg: string | null }[];
  if (!r?.live) return null;
  return `"${Number(r.seq)}-${Number(r.tt ?? 0)}-${Number(r.tg ?? 0)}"`;
}

/** The task a name stands for: an app's own name from dav_names, or the task id itself. */
export async function taskAt(db: Pick<Db, "select">, c: TaskColl, name: string): Promise<string | null> {
  const [m] = await db.select({ id: davNames.recordId }).from(davNames).where(and(eq(davNames.containerId, c.id), eq(davNames.name, name)));
  if (m?.id) return m.id;
  const base = name.endsWith(".ics") ? name.slice(0, -4) : "";
  return UUID.test(base) ? base.toLowerCase() : null;
}

async function uidOfTask(db: Pick<Db, "select">, c: TaskColl, id: string): Promise<string> {
  const [m] = await db.select({ uid: davNames.uid }).from(davNames).where(and(eq(davNames.containerId, c.id), eq(davNames.recordId, id)));
  return m?.uid ?? id;
}

/** The task with this UID in the list, live or in the trash. */
async function taskOfUid(db: Pick<Db, "select">, c: TaskColl, uid: string): Promise<Task | undefined> {
  const [m] = await db.select({ id: davNames.recordId }).from(davNames).where(and(eq(davNames.containerId, c.id), eq(davNames.uid, uid)));
  const id = m?.id ?? (UUID.test(uid) ? uid.toLowerCase() : null);
  if (!id) return undefined;
  const [t] = await db.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.listId, c.id)));
  return t;
}

export async function taskBody(db: Db, c: TaskColl, id: string, a: DavAuth): Promise<string | null> {
  const [t] = await db.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.listId, c.id), isNull(tasks.deletedAt)));
  if (!t) return null;
  const tagNames = (await db.select({ name: tags.name }).from(taskTags).innerJoin(tags, eq(tags.id, taskTags.tagId))
    .where(and(eq(taskTags.taskId, id), isNull(taskTags.deletedAt), isNull(tags.deletedAt))).orderBy(asc(tags.name))).map((x) => x.name);
  const uid = await uidOfTask(db, c, id);
  const parentUid = t.parentId ? await uidOfTask(db, c, t.parentId) : null;
  return renderTask(t, { uid, parentUid, tags: tagNames, allDayTime: a.allDayTime });
}

/** Bodies of many tasks at once (a multiget, a query, a sync report), by task id. */
export async function taskBodies(db: Db, c: TaskColl, ids: string[] | null, a: DavAuth): Promise<Map<string, string>> {
  const rows0 = await db.select().from(tasks).where(and(eq(tasks.listId, c.id), isNull(tasks.deletedAt)));
  const want = ids ? new Set(ids) : null;
  const picked = rows0.filter((t) => !want || want.has(t.id));
  const tagRows = await db.select({ taskId: taskTags.taskId, name: tags.name }).from(taskTags).innerJoin(tags, eq(tags.id, taskTags.tagId))
    .where(and(eq(taskTags.listId, c.id), isNull(taskTags.deletedAt), isNull(tags.deletedAt))).orderBy(asc(tags.name));
  const names = await namesOf(db, c.id);
  const uidOf = new Map(names.filter((n) => n.recordId).map((n) => [n.recordId!, n.uid]));
  const tagsOf = new Map<string, string[]>();
  for (const x of tagRows) { const l = tagsOf.get(x.taskId); if (l) l.push(x.name); else tagsOf.set(x.taskId, [x.name]); }
  const out = new Map<string, string>();
  for (const t of picked) {
    out.set(t.id, renderTask(t, {
      uid: uidOf.get(t.id) ?? t.id, parentUid: t.parentId ? (uidOf.get(t.parentId) ?? t.parentId) : null,
      tags: tagsOf.get(t.id) ?? [], allDayTime: a.allDayTime,
    }));
  }
  return out;
}

export function renderTask(t: Task, o: { uid: string; parentUid: string | null; tags: string[]; allDayTime: string }): string {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//remio//Tasks//EN", "CALSCALE:GREGORIAN", "BEGIN:VTODO"];
  L.push(`UID:${o.uid}`, `DTSTAMP:${utcStamp(t.updatedAt)}`, `CREATED:${utcStamp(t.createdAt)}`, `LAST-MODIFIED:${utcStamp(t.updatedAt)}`);
  L.push(`SUMMARY:${escapeText(t.title)}`);
  if (t.notes) L.push(`DESCRIPTION:${escapeText(t.notes)}`);
  if (t.remindDate) {
    const v = t.remindTime ? `:${basic(t.remindDate)}T${t.remindTime.slice(0, 2)}${t.remindTime.slice(3, 5)}00` : `;VALUE=DATE:${basic(t.remindDate)}`;
    L.push(`DTSTART${v}`, `DUE${v}`);
  }
  if (PRIORITY_OUT[t.priority]) L.push(`PRIORITY:${PRIORITY_OUT[t.priority]}`);
  if (t.completedAt) L.push("STATUS:COMPLETED", `COMPLETED:${utcStamp(t.completedAt)}`, "PERCENT-COMPLETE:100");
  else L.push("STATUS:NEEDS-ACTION");
  const rule = parseRule(t.repeatRule);
  if (rule && t.remindDate) {
    L.push(`RRULE:${toRrule(rule)}`);
    if (rule.mode === "completion") L.push("X-REMIO-REPEAT-FROM:COMPLETION");
  }
  if (o.parentUid) L.push(`RELATED-TO;RELTYPE=PARENT:${o.parentUid}`);
  if (o.tags.length) L.push(`CATEGORIES:${o.tags.map(escapeText).join(",")}`);
  L.push(`X-REMIO-FLAGGED:${t.flagged ? "TRUE" : "FALSE"}`, `X-REMIO-URGENT:${t.urgent ? "TRUE" : "FALSE"}`);
  if (t.remindDate && !t.completedAt) {
    // the reminder at the task's time, or at the all-day time of the account; the early one before it
    const at = t.remindTime ? 0 : minutesOf(o.allDayTime);
    const triggers = [at, ...(t.earlyOffsetMin ? [at - t.earlyOffsetMin] : [])];
    for (const m of triggers) {
      L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(t.title)}`, `TRIGGER:${formatDuration(m)}`, "END:VALARM");
    }
  }
  L.push("END:VTODO", "END:VCALENDAR");
  return write(L);
}

/** Fields of a VTODO in the shape of the task entity; `completed` says what the app did with the status. */
type Parsed = { uid: string; fields: Record<string, unknown>; completed: Date | null; relatedUid: string | null; rruleSent: boolean; unreadableRule: boolean };

export function readTodo(todo: Comp, existing: Task | undefined, a: DavAuth, now: Date): Parsed {
  const uid = prop(todo, "UID")?.value.trim();
  if (!uid || uid.length > 1000 || /[\u0000-\u001F\u007F]/.test(uid)) throw new DavError(400, davError(`{${CALDAV}}valid-calendar-object-resource`));
  const fields: Record<string, unknown> = {};
  const title = unescapeText(prop(todo, "SUMMARY")?.value ?? "").trim().slice(0, 1000);
  fields.title = title || existing?.title || UNTITLED[a.locale];
  fields.notes = unescapeText(prop(todo, "DESCRIPTION")?.value ?? "").slice(0, 20000);
  const when = parseWhen(prop(todo, "DUE")) ?? parseWhen(prop(todo, "DTSTART"));
  if (when?.utc && when.time) {
    const local = localParts(new Date(`${when.date}T${when.time}:00Z`), zoneOf(a));
    fields.remind_date = local.date;
    fields.remind_time = local.time;
  } else {
    // a time with a zone keeps its wall clock: the task's time is floating
    fields.remind_date = when?.date ?? null;
    fields.remind_time = when?.time ?? null;
  }
  const pr = Number(prop(todo, "PRIORITY")?.value ?? 0);
  fields.priority = pr >= 1 && pr <= 4 ? 3 : pr === 5 ? 2 : pr >= 6 && pr <= 9 ? 1 : 0;

  const status = prop(todo, "STATUS")?.value.trim().toUpperCase();
  const done = status === "COMPLETED" || (!!prop(todo, "COMPLETED") && status !== "NEEDS-ACTION" && status !== "IN-PROCESS");
  let completed: Date | null = null;
  if (done) {
    const c = parseWhen(prop(todo, "COMPLETED"));
    const t = c?.utc && c.time ? Date.parse(`${c.date}T${c.time}:00Z`) : NaN;
    completed = Number.isFinite(t) && t <= now.getTime() + 60_000 ? new Date(t) : now;
  }

  const rr = prop(todo, "RRULE");
  const mode = prop(todo, "X-REMIO-REPEAT-FROM")?.value.trim().toUpperCase() === "COMPLETION" ? "completion"
    : (parseRule(existing?.repeatRule)?.mode ?? "schedule");
  const rule = rr ? fromRrule(rr.value, mode) : null;
  if (!rr) fields.repeat_rule = null;
  else if (rule) fields.repeat_rule = rule;
  // an RRULE remio cannot keep leaves the task's own rule as it was

  // the earliest alarm before the reminder is the early reminder
  const at = fields.remind_time ? 0 : minutesOf(a.allDayTime);
  let early: number | null = null;
  for (const alarm of todo.comps.filter((x) => x.name === "VALARM")) {
    const tr = prop(alarm, "TRIGGER");
    if (!tr || tr.params.VALUE === "DATE-TIME") continue;
    const m = parseDuration(tr.value);
    if (m !== null && m < at) early = Math.max(early ?? 0, Math.min(at - m, 525600));
  }
  fields.early_offset_min = fields.remind_date ? early : null;
  for (const [x, f] of [["X-REMIO-FLAGGED", "flagged"], ["X-REMIO-URGENT", "urgent"]] as const) {
    const v = prop(todo, x)?.value.trim().toUpperCase();
    if (v === "TRUE" || v === "FALSE") fields[f] = v === "TRUE";
  }
  const rel = props(todo, "RELATED-TO").find((p) => !p.params.RELTYPE || p.params.RELTYPE.toUpperCase() === "PARENT");
  return { uid, fields, completed, relatedUid: rel?.value.trim() || null, rruleSent: !!rr, unreadableRule: !!rr && !rule };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** The task's stored value of a field, in the form readTodo gives it. */
function stored(t: Task, f: string): unknown {
  switch (f) {
    case "title": return t.title;
    case "notes": return t.notes;
    case "remind_date": return t.remindDate;
    case "remind_time": return t.remindTime ? t.remindTime.slice(0, 5) : null;
    case "early_offset_min": return t.earlyOffsetMin;
    case "priority": return t.priority;
    case "repeat_rule": return parseRule(t.repeatRule) ?? t.repeatRule;
    case "flagged": return t.flagged;
    case "urgent": return t.urgent;
    default: return undefined;
  }
}

function todoOf(body: string): Comp {
  let cal;
  try { cal = parse(body); } catch (e) {
    if (e instanceof IcalError) throw new DavError(400, davError(`{${CALDAV}}valid-calendar-data`));
    throw e;
  }
  const todos = cal.comps.filter((x) => x.name === "VTODO");
  if (!todos.length) {
    if (cal.comps.some((x) => x.name === "VEVENT")) throw new DavError(403, davError(`{${CALDAV}}supported-calendar-component`));
    throw new DavError(400, davError(`{${CALDAV}}valid-calendar-object-resource`));
  }
  // overrides of a recurring task (RECURRENCE-ID) have no place in remio: the series counts
  return todos.find((x) => !prop(x, "RECURRENCE-ID")) ?? todos[0]!;
}

/** PUT of a task object. */
export async function putTask(db: Db, a: DavAuth, c: TaskColl, name: string, body: string, cond: Cond, ctx: Ctx, base: string) {
  const todo = todoOf(body);
  const now = new Date(ctx.now ?? Date.now());
  let created = false, taskId = "";
  await pushAtomic(db, a, async (tx) => {
    const atId = await taskAt(tx, c, name);
    const [existing0]: Task[] = atId ? await tx.select().from(tasks).where(and(eq(tasks.id, atId), eq(tasks.listId, c.id))).for("update") : [];
    const etag = existing0 && !existing0.deletedAt ? await taskEtag(tx, c, existing0.id) : null;
    if (cond.ifNoneMatch && (cond.ifNoneMatch.trim() === "*" ? !!etag : etagMatches(cond.ifNoneMatch, etag))) throw new DavError(412);
    if (cond.ifMatch && !etagMatches(cond.ifMatch, etag)) throw new DavError(412);
    const p = readTodo(todo, etag ? existing0 : undefined, a, now);
    if (etag && (await uidOfTask(tx, c, existing0!.id)) !== p.uid) throw new DavError(409, davError(`{${CALDAV}}no-uid-conflict`));
    let existing = etag ? existing0 : undefined;
    if (!existing) {
      const other = await taskOfUid(tx, c, p.uid);
      if (other && !other.deletedAt) {
        const names = await namesOf(tx, c.id);
        const n = names.find((x) => x.recordId === other.id)?.name ?? `${other.id}.ics`;
        throw new DavError(409, davError(`{${CALDAV}}no-uid-conflict`, href(`${base}${encodeURIComponent(n)}`)));
      }
      // the same task back from the trash keeps its id, subtasks and history
      if (other?.deletedAt) existing = other;
      else if (existing0?.deletedAt) existing = existing0;
    }
    created = !etag;
    const h = hlcAfter(existing ? [existing] : [], ctx.now);
    const F = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { v, hlc: h }]));
    const changes: Change[] = [];

    // the parent: a live task at the top of the same list, never the task itself
    let parentId: string | null = null;
    if (p.relatedUid) {
      const par = await taskOfUid(tx, c, p.relatedUid);
      if (par && !par.deletedAt && !par.parentId && par.id !== existing?.id) parentId = par.id;
    }
    if (parentId && existing) {
      const [child] = await tx.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.parentId, existing.id), isNull(tasks.deletedAt))).limit(1);
      if (child) parentId = null; // a task with subtasks stays at the top
    }

    const fields: Record<string, unknown> = {};
    if (existing) {
      for (const [f, v] of Object.entries(p.fields)) if (!same(stored(existing, f), v)) fields[f] = v;
      if (!same(existing.parentId, parentId)) fields.parent_id = parentId;
    } else {
      Object.assign(fields, p.fields, { parent_id: parentId, flagged: p.fields.flagged ?? false, urgent: p.fields.urgent ?? false });
      const [last] = await tx.select({ position: tasks.position }).from(tasks)
        .where(and(eq(tasks.listId, c.id), isNull(tasks.deletedAt), parentId ? eq(tasks.parentId, parentId) : isNull(tasks.parentId)))
        .orderBy(desc(tasks.position)).limit(1);
      fields.position = generateKeyBetween(last?.position ?? null, null);
    }

    const rule = parseRule(existing?.repeatRule);
    const wasDone = !!existing?.completedAt;
    if (p.completed && !wasDone && existing && rule && existing.remindDate) {
      // completing an occurrence (SYNC.md): a completion record and the move to the next date; the last one ends the task
      const today = localParts(p.completed, zoneOf(a)).date;
      const next = advance(rule, existing.remindDate, today);
      changes.push({
        change_id: randomUUID(), entity: "completion", id: randomUUID(), list_id: c.id,
        fields: F({ task_id: existing.id, occurrence_date: existing.remindDate, completed_at: p.completed.toISOString(), completed_by: a.userId }),
      });
      // the app moved the date itself, or did not: the rule of remio decides
      delete fields.remind_date; delete fields.remind_time; delete fields.repeat_rule;
      if (next) Object.assign(fields, { remind_date: next.date, repeat_rule: next.rule });
      else Object.assign(fields, { completed_at: p.completed.toISOString(), completed_by: a.userId });
    } else if (p.completed && !wasDone) {
      Object.assign(fields, { completed_at: p.completed.toISOString(), completed_by: a.userId });
    } else if (!p.completed && wasDone) {
      Object.assign(fields, { completed_at: null, completed_by: null });
    }

    taskId = existing?.id ?? (UUID.test(p.uid) && !(await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, p.uid.toLowerCase())))[0]
      ? p.uid.toLowerCase() : randomUUID());
    const restore = existing?.deletedAt ? { restored: h } : {};
    // the task first: a completion points at it
    if (!existing || Object.keys(fields).length || existing.deletedAt) {
      changes.unshift({ change_id: randomUUID(), entity: "task", id: taskId, list_id: c.id, fields: F(fields), ...restore });
    }
    if (created) {
      await tx.delete(davNames).where(and(eq(davNames.containerId, c.id), or(eq(davNames.name, name), eq(davNames.uid, p.uid), eq(davNames.recordId, taskId))));
      if (name !== `${taskId}.ics` || p.uid !== taskId) await tx.insert(davNames).values({ containerId: c.id, name, uid: p.uid, recordId: taskId });
    }
    return changes;
  }, ctx);
  return { created, etag: await taskEtag(db, c, taskId) };
}

/** DELETE of a task object: the task and its subtasks go to the trash (D-042). */
export async function deleteTask(db: Db, a: DavAuth, c: TaskColl, name: string, cond: Cond, ctx: Ctx) {
  await pushAtomic(db, a, async (tx) => {
    const id = await taskAt(tx, c, name);
    const etag = id ? await taskEtag(tx, c, id) : null;
    if (!etag) throw new DavError(404);
    if (cond.ifMatch && !etagMatches(cond.ifMatch, etag)) throw new DavError(412);
    const rows: Task[] = await tx.select().from(tasks)
      .where(and(eq(tasks.listId, c.id), isNull(tasks.deletedAt), or(eq(tasks.id, id!), eq(tasks.parentId, id!))));
    const h = hlcAfter(rows, ctx.now);
    // subtasks first: none is left pointing at a task in the trash
    return rows.sort((x, y) => Number(x.id === id) - Number(y.id === id))
      .map((r): Change => ({ change_id: randomUUID(), entity: "task", id: r.id, list_id: c.id, fields: {}, deleted: h }));
  }, ctx);
}

