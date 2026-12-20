import { sql } from "drizzle-orm";
import { serverHlc } from "../lib/hlc.js";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { Db } from "../db/index.js";
import { pruneVersions } from "../modules/notes/history.js";

export const RETENTION_DAYS = 30; // D-015
const ORPHAN_GRACE_MS = 24 * 3600_000;
export type CleanupResult = { at: string; rows: number; files: number; orphans: number };

/**
 * Physically removes what was deleted more than 30 days ago, with everything that hangs off it, and the files of
 * removed attachments. Sets sync_state.purged_seq so a client that is further behind than the retention gets
 * 410 cursor_expired and does a full resync (D-037).
 */
export async function runCleanup(db: Db, dataDir: string, now = new Date()): Promise<CleanupResult> {
  const cut = sql`${new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString()}::timestamptz`;
  const dueLists = sql`select id from lists where deleted_at < ${cut}`;
  // a deleted list takes all its records with it, a deleted task its subtasks, records and attachments
  const dueTasks = sql`select id from tasks where deleted_at < ${cut} or list_id in (${dueLists})
    or parent_id in (select id from tasks where deleted_at < ${cut})`;
  const dueTags = sql`select id from tags where deleted_at < ${cut} or list_id in (${dueLists})`;
  const dueAtt = sql`deleted_at < ${cut} or list_id in (${dueLists}) or task_id in (${dueTasks})`;
  // calendars: a deleted calendar takes its events, a deleted master its overrides, an event its reminders
  const dueCals = sql`select id from calendars where deleted_at < ${cut}`;
  const dueEvents = sql`select id from events where deleted_at < ${cut} or calendar_id in (${dueCals})
    or series_id in (select id from events where deleted_at < ${cut})`;

  let noteKeys: string[] = [];
  const { keys, rows } = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2)`); // same lock as every seq-assigning write
    const tombstones = ["lists", "list_members", "tags", "tasks", "task_tags", "attachments", "calendars", "calendar_members", "events", "event_alarms", "event_attendees", "event_guests", "links"]
      .map((t) => `select seq from ${t} where deleted_at < `).map((q) => sql`${sql.raw(q)}${cut}`);
    const [m] = (await tx.execute(sql`select max(seq)::text as m from (
      ${sql.join(tombstones, sql` union all `)} union all select seq from list_removals where created_at < ${cut}
      union all select seq from calendar_removals where created_at < ${cut}) s`)).rows as { m: string | null }[];
    const keys = ((await tx.execute(sql`select storage_key from attachments where ${dueAtt}`)).rows as { storage_key: string }[]).map((r) => r.storage_key);

    // notes: what was trashed more than 30 days ago, with everything below it (the foreign keys cascade to docs and file rows)
    const dueColl = sql`select id from note_collections where deleted_at < ${cut}`;
    noteKeys = ((await tx.execute(sql`
      with recursive due as (
        select id from note_nodes where deleted_at < ${cut} or collection_id in (${dueColl})
        union select n.id from note_nodes n join due on n.parent_id = due.id)
      select storage_key from note_files where note_id in (select id from due)`)).rows as { storage_key: string }[]).map((r) => r.storage_key);

    let rows = 0;
    const del = async (q: ReturnType<typeof sql>) => { rows += (await tx.execute(q)).rowCount ?? 0; };
    await del(sql`delete from note_collections where id in (${dueColl})`);
    await del(sql`delete from note_nodes where deleted_at < ${cut}`);
    await del(sql`delete from attachments where ${dueAtt}`);
    await del(sql`delete from completions where list_id in (${dueLists}) or task_id in (${dueTasks})`);
    await del(sql`delete from task_tags where deleted_at < ${cut} or list_id in (${dueLists}) or task_id in (${dueTasks}) or tag_id in (${dueTags})`);
    await del(sql`delete from tasks where id in (${dueTasks})`);
    await del(sql`delete from tags where id in (${dueTags})`);
    await del(sql`delete from list_members where deleted_at < ${cut} or list_id in (${dueLists})`);
    await del(sql`delete from lists where id in (${dueLists})`);
    await del(sql`delete from list_removals where created_at < ${cut}`);
    await del(sql`delete from event_alarms where deleted_at < ${cut} or calendar_id in (${dueCals}) or event_id in (${dueEvents})`);
    await del(sql`delete from event_attendees where deleted_at < ${cut} or calendar_id in (${dueCals}) or event_id in (${dueEvents})`);
    await del(sql`delete from event_guests where deleted_at < ${cut} or calendar_id in (${dueCals}) or event_id in (${dueEvents})`);
    await del(sql`delete from imip_sent where sent_at < now() - interval '1 day'`);
    await del(sql`delete from events where id in (${dueEvents})`);
    await del(sql`delete from ics_feeds where calendar_id in (${dueCals})`);
    await del(sql`delete from calendar_notices where calendar_id in (${dueCals})`);
    await del(sql`delete from calendar_members where deleted_at < ${cut} or calendar_id in (${dueCals})`);
    await del(sql`delete from caldav_objects where calendar_id in (${dueCals})`);
    await del(sql`delete from caldav_collections where calendar_id in (${dueCals})`);
    await del(sql`delete from calendars where id in (${dueCals})`);
    // a subscribed address nobody points at any more (D-093)
    await del(sql`delete from calendar_sources s where not exists (select 1 from calendars c where c.source_id = s.id)`);
    await del(sql`delete from calendar_removals where created_at < ${cut}`);
    // links (D-101): one whose end is gone goes to the trash with a new seq, so clients drop it; then purged like the rest
    await del(sql`delete from links where deleted_at < ${cut}`);
    await tx.execute(sql`update links set deleted_at = now(), deleted_hlc = ${serverHlc()}, seq = nextval('change_seq'), updated_at = now()
      where deleted_at is null and (
        (source_type = 'task' and not exists (select 1 from tasks where id = links.source_id))
        or (source_type = 'event' and not exists (select 1 from events where id = links.source_id))
        or (source_type = 'note' and not exists (select 1 from note_nodes where id = links.source_id))
        or (target_type = 'task' and not exists (select 1 from tasks where id = links.target_id))
        or (target_type = 'event' and not exists (select 1 from events where id = links.target_id))
        or (target_type = 'note' and not exists (select 1 from note_nodes where id = links.target_id)))`);
    await del(sql`delete from sync_changes where created_at < ${cut}`);
    // sign-in throttling: a day-old counter or lock means nothing any more (D-075)
    await del(sql`delete from login_failures where coalesce(locked_until, since) < now() - interval '1 day'`);
    if (m?.m) {
      await tx.execute(sql`insert into sync_state (id, purged_seq) values (1, ${m.m}::bigint)
        on conflict (id) do update set purged_seq = greatest(sync_state.purged_seq, excluded.purged_seq)`);
    }
    return { keys, rows };
  });

  const root = path.resolve(dataDir, "attachments");
  let files = 0;
  for (const k of [...keys, ...noteKeys]) {
    const p = path.resolve(root, k);
    if (p.startsWith(root + path.sep)) { await rm(p, { force: true }); files++; }
  }
  return { at: now.toISOString(), rows: rows + await pruneVersions(db, now), files, orphans: await sweepOrphans(db, root, now) };
}

/** Files without a database row (a failed delete, a leftover temp upload) older than a day. A row always exists before its file. */
export async function sweepOrphans(db: Db, root: string, now: Date) {
  const known = new Set(((await db.execute(sql`select storage_key from attachments union all select storage_key from note_files`)).rows as { storage_key: string }[]).map((r) => r.storage_key));
  let removed = 0;
  for (const dir of await readdir(root).catch(() => [] as string[])) {
    for (const name of await readdir(path.join(root, dir)).catch(() => [] as string[])) {
      const p = path.join(root, dir, name);
      const st = await stat(p).catch(() => null);
      if (!st?.isFile() || known.has(`${dir}/${name}`) || now.getTime() - st.mtimeMs < ORPHAN_GRACE_MS) continue;
      await rm(p, { force: true });
      removed++;
    }
  }
  return removed;
}

/** One run at a time; remembers the last result for the administration overview. */
export class Cleanup {
  last: CleanupResult | null = null;
  private running: Promise<CleanupResult> | null = null;
  constructor(private db: Db, private dataDir: string) {}
  run() {
    return (this.running ??= runCleanup(this.db, this.dataDir).then((r) => (this.last = r)).finally(() => { this.running = null; }));
  }
}
