import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendars, davNames, listMembers, lists } from "../../db/schema.js";
import { serverHlc, parseHlc } from "../../lib/hlc.js";

/**
 * What the CalDAV server (D-105) shows of an account: every calendar the user is a member of as a collection of
 * events, every list as a collection of tasks. An object is all rows of one UID (a series with its overrides) or
 * one task. ETags and the sync token come from `seq`, which every change raises (one global sequence).
 */
export type EventColl = {
  type: "events"; id: string; name: string; color: string | null; position: string; role: "owner" | "write" | "read" | "busy";
  kind: string; memberSeq: number; ownSeq: number;
};
export type TaskColl = { type: "tasks"; id: string; name: string; color: string | null; position: string; memberSeq: number; ownSeq: number };
export type Coll = EventColl | TaskColl;

export class DavError extends Error {
  constructor(public status: number, public body?: string, public headers: Record<string, string> = {}) { super(`dav ${status}`); }
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export async function collections(db: Pick<Db, "select">, userId: string): Promise<Coll[]> {
  const cals = await db.select({
    id: calendars.id, name: calendars.name, color: calendars.color, mine: calendarMembers.color, position: calendarMembers.position,
    role: calendarMembers.role, kind: calendars.kind, memberSeq: calendarMembers.seq, ownSeq: calendars.seq,
  }).from(calendarMembers).innerJoin(calendars, eq(calendars.id, calendarMembers.calendarId))
    .where(and(eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt), isNull(calendars.deletedAt)));
  const ls = await db.select({
    id: lists.id, name: lists.name, color: lists.color, position: listMembers.position, memberSeq: listMembers.seq, ownSeq: lists.seq,
  }).from(listMembers).innerJoin(lists, eq(lists.id, listMembers.listId))
    .where(and(eq(listMembers.userId, userId), isNull(listMembers.deletedAt), isNull(lists.deletedAt)));
  const byPos = <T extends { position: string; id: string }>(a: T, b: T) => (a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1);
  return [
    ...cals.sort(byPos).map((c): Coll => ({
      type: "events", id: c.id, name: c.name, color: c.mine ?? c.color, position: c.position, role: c.role as EventColl["role"],
      kind: c.kind, memberSeq: num(c.memberSeq), ownSeq: num(c.ownSeq),
    })),
    ...ls.sort(byPos).map((l): Coll => ({ type: "tasks", id: l.id, name: l.name, color: l.color, position: l.position, memberSeq: num(l.memberSeq), ownSeq: num(l.ownSeq) })),
  ];
}

export async function collection(db: Pick<Db, "select">, userId: string, id: string): Promise<Coll | null> {
  return (await collections(db, userId)).find((c) => c.id === id) ?? null;
}

/** Owner and Upravuje change events of a local or connected calendar; a subscription and holidays only get personal alerts. */
export const writableEvents = (c: EventColl) => (c.role === "owner" || c.role === "write") && (c.kind === "local" || c.kind === "caldav");

/** The object of the listing: its name in the collection, its UID or task, its ETag and the highest seq behind it. */
export type Obj = { name: string; uid: string; taskId?: string; etag: string; seq: number; live: boolean };

const SAFE_NAME = /^[A-Za-z0-9._@+-]{1,200}$/;
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

/** The name an object gets when no app chose one: the UID itself when it is safe in a path, otherwise ~base64url. */
export function defaultName(uid: string, taken?: Set<string>): string {
  const plain = `${uid}.ics`;
  return SAFE_NAME.test(uid) && !uid.startsWith("~") && !taken?.has(plain) ? plain : `~${b64(uid)}.ics`;
}

/** The UID a name stands for when no row in dav_names says otherwise. */
export function uidOfName(name: string): string | null {
  if (!name.endsWith(".ics") || name.length > 1000) return null;
  const base = name.slice(0, -4);
  if (base.startsWith("~")) {
    if (!/^[A-Za-z0-9_-]+$/.test(base.slice(1))) return null;
    const uid = Buffer.from(base.slice(1), "base64url").toString("utf8");
    return uid && b64(uid) === base.slice(1) ? uid : null;
  }
  return base || null;
}

type NameRow = { name: string; uid: string; recordId: string | null };
export const namesOf = (db: Pick<Db, "select">, containerId: string): Promise<NameRow[]> =>
  db.select({ name: davNames.name, uid: davNames.uid, recordId: davNames.recordId }).from(davNames).where(eq(davNames.containerId, containerId));

const etagOf = (...parts: number[]) => `"${parts.join("-")}"`;

/** Every object of a collection the user can reach, gone ones too (`live: false`) for the sync report. */
export async function listObjects(db: Db, c: Coll, userId: string): Promise<Obj[]> {
  const names = await namesOf(db, c.id);
  const taken = new Set(names.map((n) => n.name));
  if (c.type === "events") {
    const rows = (await db.execute(sql`with al as (select x.uid, max(a.seq) as s from event_alarms a join events x on x.id = a.event_id
          where a.calendar_id = ${c.id} and a.user_id = ${userId} group by x.uid)
      select e.uid, max(e.seq) as s, bool_or(e.deleted_at is null and e.series_id is null) as live, al.s as a
      from events e left join al on al.uid = e.uid where e.calendar_id = ${c.id} group by e.uid, al.s`)).rows as { uid: string; s: string; live: boolean; a: string | null }[];
    const nameOf = new Map(names.map((n) => [n.uid, n.name]));
    return rows.map((r) => ({
      name: nameOf.get(r.uid) ?? defaultName(r.uid, taken), uid: r.uid, live: r.live,
      etag: etagOf(num(r.s), num(r.a), c.memberSeq), seq: Math.max(num(r.s), num(r.a)),
    }));
  }
  const rows = (await db.execute(sql`select t.id, t.seq, t.deleted_at is null as live, max(tt.seq) as tt
    from tasks t left join task_tags tt on tt.task_id = t.id where t.list_id = ${c.id} group by t.id`)).rows as { id: string; seq: string; live: boolean; tt: string | null }[];
  const [tg] = (await db.execute(sql`select max(seq) as s from tags where list_id = ${c.id}`)).rows as { s: string | null }[];
  const byRecord = new Map(names.filter((n) => n.recordId).map((n) => [n.recordId!, n]));
  return rows.map((r) => {
    const n = byRecord.get(r.id);
    return {
      name: n?.name ?? `${r.id}.ics`, uid: n?.uid ?? r.id, taskId: r.id, live: r.live,
      etag: etagOf(num(r.seq), num(r.tt), num(tg?.s)), seq: Math.max(num(r.seq), num(r.tt)),
    };
  });
}

/** The collection's version: anything that changes what an object looks like to this user raises it. */
export async function collectionSeq(db: Db, c: Coll, userId: string): Promise<number> {
  const q = c.type === "events"
    ? sql`select greatest(
        (select max(seq) from events where calendar_id = ${c.id}),
        (select max(seq) from event_alarms where calendar_id = ${c.id} and user_id = ${userId})) as s`
    : sql`select greatest(
        (select max(seq) from tasks where list_id = ${c.id}),
        (select max(seq) from task_tags where list_id = ${c.id}),
        (select max(seq) from tags where list_id = ${c.id})) as s`;
  const [r] = (await db.execute(q)).rows as { s: string | null }[];
  return Math.max(num(r?.s), c.memberSeq, c.ownSeq);
}

/**
 * Sync tokens (RFC 6578) carry the seq and when they were made. Rows purged from the trash after 30 days (D-015)
 * leave no trace, so an older token is refused and the app lists the collection again.
 */
const TOKEN = "https://remio.app/ns/sync/";
const TOKEN_MAX_AGE_MS = 25 * 86_400_000;
export const syncToken = (seq: number, now = Date.now()) => `${TOKEN}${seq}-${now}`;
export function parseToken(t: string, now = Date.now()): number | null {
  const m = new RegExp(`^${TOKEN.replace(/[.]/g, "\\.")}(\\d+)-(\\d+)$`).exec(t.trim());
  if (!m || now - Number(m[2]) > TOKEN_MAX_AGE_MS || Number(m[2]) > now + 60_000) return null;
  return Number(m[1]);
}

/** An HLC that wins over every HLC already on the rows a CalDAV write touches (a device may run a little ahead). */
export function hlcAfter(rows: { hlc?: unknown; deletedHlc?: string | null; restoredHlc?: string | null }[], now = Date.now()): string {
  let wall = now;
  for (const r of rows) {
    for (const h of [...Object.values((r.hlc ?? {}) as Record<string, string>), r.deletedHlc, r.restoredHlc]) {
      const p = h ? parseHlc(h) : null;
      if (p && p.wall >= wall) wall = p.wall + 1;
    }
  }
  return wall === now ? serverHlc(now) : `${wall}.0000.dav`;
}

/** Colours remio stores by name (the default calendar is "blue"), as CalDAV apps want them. */
const NAMED: Record<string, string> = {
  blue: "#0071E3", green: "#1B8A3D", orange: "#C46F00", purple: "#8E3FC8", teal: "#0E7C86", red: "#C0204A",
  indigo: "#5E5CE6", gray: "#6B7785", grey: "#6B7785", yellow: "#B38F00", pink: "#C0207A", brown: "#8A5A2B",
};
export function davColor(c: string | null): string | null {
  if (!c) return null;
  if (/^#[0-9a-f]{6}$/i.test(c)) return `${c.toUpperCase()}FF`;
  if (/^#[0-9a-f]{8}$/i.test(c)) return c.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${[...c.slice(1)].map((x) => x + x).join("").toUpperCase()}FF`;
  const n = NAMED[c.toLowerCase()];
  return n ? `${n}FF` : null;
}
