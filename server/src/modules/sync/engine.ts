import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/index.js";
import { attachments, listMembers, listRemovals, lists, syncChanges, syncState, tags, tasks } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { MAX_FUTURE_MS, cmpHlc, parseHlc, serverHlc } from "../../lib/hlc.js";
import { ENTITIES, toRecord } from "./entities.js";

export type Change = {
  change_id: string; entity: string; id: string; list_id: string;
  fields: Record<string, { v?: unknown; hlc: string }>; deleted?: string | null; restored?: string | null;
};
export type Result = {
  change_id: string; status: "applied" | "partial" | "rejected";
  lost_fields?: string[]; error?: { code: string; message: string };
};
type Auth = { userId: string; deviceId: string };
export type Effects = { lists: Set<string>; assigned: { userId: string; listId: string }[] };
export type Ctx = { maxAttachmentBytes: number; now?: number; effects?: Effects };
type Fx = { changed?: boolean; assigned?: { userId: string; listId: string } };

class Reject extends Error {
  constructor(public code: string, message = code) { super(message); }
}
const rejected = (id: string, e: Reject): Result => ({ change_id: id, status: "rejected", error: { code: e.code, message: e.message } });
const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
const pgCode = (e: any) => e?.cause?.code ?? e?.code;

export const memberRole = async (tx: any, listId: string, userId: string) => {
  const [r] = await tx.select({ role: listMembers.role }).from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
  return r?.role as "owner" | "member" | undefined;
};

/**
 * Applies one change atomically and idempotently (by change_id).
 * Every transaction that assigns `seq` takes the same advisory lock, so seq order equals commit order
 * and a pull cursor can never skip a row that commits late. Stage 4 writers must take it too.
 */
export async function pushChange(db: Db, auth: Auth, ch: Change, ctx: Ctx): Promise<Result> {
  const now = ctx.now ?? Date.now();
  const fx: Fx = {}; // collected inside the transaction, published only after it committed
  try {
    const out = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(2)`);
      const [prior] = await tx.select().from(syncChanges).where(eq(syncChanges.changeId, ch.change_id));
      if (prior) {
        if (prior.deviceId !== auth.deviceId) throw new Reject("conflict", "change_id already used");
        return prior.result as Result;
      }
      const result = await apply(tx, auth, ch, ctx, now, fx);
      await tx.insert(syncChanges).values({ changeId: ch.change_id, deviceId: auth.deviceId, result });
      return result;
    });
    if (fx.changed && ctx.effects) {
      ctx.effects.lists.add(ch.list_id);
      if (fx.assigned) ctx.effects.assigned.push(fx.assigned);
    }
    return out;
  } catch (e: any) {
    let rej: Reject;
    if (e instanceof Reject) rej = e;
    else if (pgCode(e) === "23505") rej = new Reject(ch.entity === "completion" ? "duplicate" : "conflict", "unique constraint");
    else throw e; // unexpected: 500, the client retries the whole batch
    const result = rejected(ch.change_id, rej);
    await db.insert(syncChanges).values({ changeId: ch.change_id, deviceId: auth.deviceId, result }).onConflictDoNothing();
    return result;
  }
}

async function apply(tx: any, auth: Auth, ch: Change, ctx: Ctx, now: number, fx: Fx): Promise<Result> {
  const spec = ENTITIES[ch.entity];
  if (!spec || (spec.readOnly && ch.entity !== "list_member")) throw new Reject("unsupported_entity");
  if (ch.entity === "list" && ch.id !== ch.list_id) throw new Reject("validation", "list id must equal list_id");

  if (ch.deleted && ch.restored) throw new Reject("validation", "a change cannot delete and restore");
  const names = Object.keys(ch.fields);
  if (names.length > 40) throw new Reject("validation", "too many fields");
  for (const h of [...names.map((n) => ch.fields[n]!.hlc), ...(ch.deleted ? [ch.deleted] : []), ...(ch.restored ? [ch.restored] : [])]) {
    const p = parseHlc(h);
    if (!p) throw new Reject("validation", "invalid hlc");
    if (p.wall > now + MAX_FUTURE_MS) throw new Reject("hlc_too_far_ahead");
  }
  const parsed: Record<string, any> = {};
  for (const n of names) {
    const fld = spec.fields[n];
    if (!fld) throw new Reject("validation", `unknown field ${n}`);
    if (fld.serverOnly) throw new Reject("validation", `${n} is read-only`);
    const r = fld.schema.safeParse(ch.fields[n]!.v);
    if (!r.success) throw new Reject("validation", `invalid value for ${n}`);
    parsed[n] = r.data;
  }

  const [existing] = await tx.select().from(spec.table).where(eq(spec.table.id, ch.id)).for("update");
  if (existing && existing[spec.listCol] !== ch.list_id) throw new Reject("forbidden");
  const role = await memberRole(tx, ch.list_id, auth.userId);
  if (!role && !(ch.entity === "list" && !existing)) throw new Reject("forbidden");
  if (ch.entity === "list_member") {
    // only the member themself, only their own row, only position (membership changes use the members API)
    if (!existing || existing.userId !== auth.userId || ch.deleted || ch.restored) throw new Reject("forbidden");
  }
  if (ch.entity === "attachment" && parsed.size_bytes > ctx.maxAttachmentBytes) throw new Reject("too_large");
  if (ch.entity !== "list") {
    const [l] = await tx.select({ d: lists.deletedAt }).from(lists).where(eq(lists.id, ch.list_id));
    if (!l || l.d) throw new Reject("list_deleted");
  }
  if (!existing) {
    if ((ch.deleted || ch.restored) && !names.length) throw new Reject("not_found"); // e.g. already purged
    const missing = Object.entries(spec.fields).filter(([n, f]) => f.required && !(n in parsed)).map(([n]) => n);
    if (missing.length) throw new Reject("validation", `missing fields: ${missing.join(", ")}`);
  }
  await checkRefs(tx, ch, parsed, auth);

  const stored: Record<string, string> = existing?.hlc ?? {};
  const hlc = { ...stored };
  const set: Record<string, any> = {};
  const lost: string[] = [];
  for (const n of names) {
    const fld = spec.fields[n]!;
    if (existing && fld.immutable) {
      if (!same(existing[fld.col], parsed[n])) throw new Reject("immutable_field", n);
      continue;
    }
    const h = ch.fields[n]!.hlc;
    if (!stored[n] || cmpHlc(h, stored[n]) > 0) { set[fld.col] = parsed[n]; hlc[n] = h; } else lost.push(n);
  }
  // Trash (D-042): a delete and a restore are two last-write-wins registers, the record is in the trash while deleted > restored.
  // Edits keep applying per field either way; the purge after 30 days is what makes a delete final (D-015).
  if (ch.deleted || ch.restored) {
    if (spec.noDelete) throw new Reject("append_only");
    if (spec.ownerOnlyDelete && role !== "owner") throw new Reject("forbidden");
    let dh: string | null = existing?.deletedHlc ?? null, rh: string | null = existing?.restoredHlc ?? null;
    if (ch.deleted && (!dh || cmpHlc(ch.deleted, dh) > 0)) { dh = ch.deleted; set.deletedHlc = dh; }
    if (ch.restored && (!rh || cmpHlc(ch.restored, rh) > 0)) { rh = ch.restored; set.restoredHlc = rh; }
    const inTrash = !!dh && (!rh || cmpHlc(dh, rh) > 0);
    if (inTrash && !existing?.deletedAt) set.deletedAt = new Date(now);
    if (!inTrash && existing?.deletedAt) {
      await checkRestorable(tx, ch, existing);
      set.deletedAt = null;
    }
  }

  if (!existing || Object.keys(set).length) fx.changed = true;
  if (ch.entity === "task" && set.assigneeId && set.assigneeId !== existing?.assigneeId && set.assigneeId !== auth.userId) {
    fx.assigned = { userId: set.assigneeId, listId: ch.list_id };
  }
  if (!existing) {
    const extra: Record<string, unknown> = {};
    if (ch.entity === "attachment") {
      const k = randomUUID();
      extra.storageKey = `${k.slice(0, 2)}/${k}`; // server-generated, never from the client
      hlc.status = serverHlc(now);
    }
    await tx.insert(spec.table).values({
      id: ch.id, ...set, ...extra, hlc,
      ...(spec.listCol === "listId" ? { listId: ch.list_id } : {}),
      ...(spec.ownerCol ? { [spec.ownerCol]: auth.userId } : {}),
    });
    if (ch.entity === "list") {
      const s = serverHlc(now);
      await tx.insert(listMembers).values({
        id: randomUUID(), listId: ch.id, userId: auth.userId, role: "owner", position: parsed.position,
        hlc: { user_id: s, role: s, position: s, joined_at: s },
      });
    }
  } else if (Object.keys(set).length) {
    await tx.update(spec.table)
      .set({ ...set, hlc, seq: sql`nextval('change_seq')`, updatedAt: new Date(now) })
      .where(eq(spec.table.id, ch.id));
  }
  return lost.length ? { change_id: ch.change_id, status: "partial", lost_fields: lost } : { change_id: ch.change_id, status: "applied" };
}

/** A record leaving the trash must not dangle: its parents have to be alive, and the list too (checked for every change). */
async function checkRestorable(tx: any, ch: Change, row: any) {
  const live = async (table: any, id: string) => !!(await tx.select({ id: table.id }).from(table).where(and(eq(table.id, id), isNull(table.deletedAt))))[0];
  const bad = new Reject("validation", "restore the parent first");
  if (ch.entity === "task" && row.parentId && !(await live(tasks, row.parentId))) throw bad;
  if (ch.entity === "task_tag" && (!(await live(tasks, row.taskId)) || !(await live(tags, row.tagId)))) throw bad;
  if (ch.entity === "attachment" && !(await live(tasks, row.taskId))) throw bad;
}

/** Cross-record rules: references stay inside the list, one level of subtasks, no impersonation. */
async function checkRefs(tx: any, ch: Change, p: Record<string, any>, auth: Auth) {
  const inList = async (table: any, id: string) =>
    !!(await tx.select({ id: table.id }).from(table)
      .where(and(eq(table.id, id), eq(table.listId, ch.list_id), isNull(table.deletedAt))))[0];
  const bad = (m: string) => new Reject("validation", m);

  if (ch.entity === "task") {
    if (p.assignee_id && !(await memberRole(tx, ch.list_id, p.assignee_id))) throw bad("assignee is not a list member");
    if (p.completed_by && p.completed_by !== auth.userId) throw bad("completed_by must be the caller");
    if (p.parent_id) {
      if (p.parent_id === ch.id) throw bad("task cannot be its own parent");
      const [par] = await tx.select({ pp: tasks.parentId }).from(tasks)
        .where(and(eq(tasks.id, p.parent_id), eq(tasks.listId, ch.list_id), isNull(tasks.deletedAt)));
      if (!par || par.pp) throw bad("invalid parent or nesting deeper than one level");
      const [child] = await tx.select({ id: tasks.id }).from(tasks)
        .where(and(eq(tasks.parentId, ch.id), isNull(tasks.deletedAt))).limit(1);
      if (child) throw bad("task with subtasks cannot become a subtask");
    }
  }
  if (ch.entity === "task_tag") {
    if (p.task_id && !(await inList(tasks, p.task_id))) throw bad("task not in list");
    if (p.tag_id && !(await inList(tags, p.tag_id))) throw bad("tag not in list");
  }
  if (ch.entity === "attachment" && p.task_id && !(await inList(tasks, p.task_id))) throw bad("task not in list");
  if (ch.entity === "completion") {
    if (p.task_id && !(await inList(tasks, p.task_id))) throw bad("task not in list");
    if (p.completed_by && p.completed_by !== auth.userId) throw bad("completed_by must be the caller");
  }
}

const ARCHIVE_DAYS = 90; // D-024: older completed tasks are fetched via /archive, not synced

/** Completed tasks older than the sync window, newest first, for on-demand viewing (D-024). Read-only, not part of the cursor. */
export async function archive(db: Db, userId: string, o: { listId?: string; before?: Date; limit: number }) {
  const mine = db.select({ id: listMembers.listId }).from(listMembers)
    .where(and(eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
  const cutoff = new Date(Date.now() - ARCHIVE_DAYS * 86_400_000);
  const upper = o.before && o.before < cutoff ? o.before : cutoff;
  const rows = await db.select().from(tasks)
    .where(and(inArray(tasks.listId, mine), isNull(tasks.deletedAt), lt(tasks.completedAt, upper), o.listId ? eq(tasks.listId, o.listId) : undefined))
    .orderBy(desc(tasks.completedAt), tasks.id).limit(o.limit + 1);
  return { records: rows.slice(0, o.limit).map((r) => toRecord("task", r)), has_more: rows.length > o.limit };
}

export async function pull(db: Db, userId: string, cursor: number, limit: number) {
  const [state] = await db.select().from(syncState);
  if (cursor > 0 && BigInt(cursor) < (state?.purgedSeq ?? 0n)) throw new ApiError(410, "cursor_expired");

  const c = BigInt(cursor);
  const mine = db.select({ id: listMembers.listId }).from(listMembers)
    .where(and(eq(listMembers.userId, userId), isNull(listMembers.deletedAt)));
  const cutoff = new Date(Date.now() - ARCHIVE_DAYS * 86_400_000);

  const items: { seq: bigint; record?: any; removed?: any }[] = [];
  for (const [entity, spec] of Object.entries(ENTITIES)) {
    const t = spec.table;
    const rows = await db.select().from(t)
      .where(and(
        gt(t.seq, c), inArray(t[spec.listCol], mine),
        entity === "task" ? or(isNull(tasks.completedAt), gt(tasks.completedAt, cutoff)) : undefined,
      ))
      .orderBy(t.seq).limit(limit + 1);
    for (const r of rows as any[]) items.push({ seq: r.seq, record: toRecord(entity, r) });
  }
  const removals = await db.select().from(listRemovals)
    .where(and(eq(listRemovals.userId, userId), gt(listRemovals.seq, c))).orderBy(listRemovals.seq).limit(limit + 1);
  for (const r of removals) items.push({ seq: r.seq, removed: { list_id: r.listId, seq: Number(r.seq) } });

  items.sort((a, b) => (a.seq < b.seq ? -1 : 1));
  const page = items.slice(0, limit);
  return {
    records: page.flatMap((i) => (i.record ? [i.record] : [])),
    list_removed: page.flatMap((i) => (i.removed ? [i.removed] : [])),
    next_cursor: page.length ? Number(page[page.length - 1]!.seq) : cursor,
    has_more: items.length > limit,
    server_hlc: serverHlc(),
  };
}
