import { sql } from "drizzle-orm";
import { copyForAttendees } from "../calendar/attendees.js";
import { disconnectAccounts } from "../calendar/caldav/routes.js";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import type { Db } from "../../db/index.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";

/** Shown wherever the account still appears in shared data (tasks it created, comments). */
export const DELETED_NAME = "Deleted account";

type Row = Record<string, any>;
export type Deleted = { devices: string[]; listIds: string[]; calendarIds: string[]; noteUsers: string[] };

/**
 * Deletes an account at once (D-069). A shared list or note collection the user owns passes to another member,
 * anything not shared is removed with its files, memberships elsewhere end like leaving. The user row stays as an
 * anonymous tombstone (status `deleted`, no name, email or sign-in identity) because shared tasks, notes and
 * comments still point at it; signing in with the same identity later makes a new empty account.
 */
export async function deleteAccount(db: Db, userId: string, dataDir: string): Promise<Deleted> {
  const keys: string[] = [];
  const out = await db.transaction(async (tx) => {
    const q = async (s: ReturnType<typeof sql>) => (await tx.execute(s)).rows as Row[];
    await tx.execute(sql`select pg_advisory_xact_lock(2)`); // sync writes (seq order)
    await tx.execute(sql`select pg_advisory_xact_lock(3)`); // notes tree and admin changes
    const [u] = await q(sql`select role, status from users where id = ${userId} for update`);
    if (!u || u.status === "deleted") throw new ApiError(404, "not_found");
    if (u.role === "admin") {
      const [{ n }] = (await q(sql`select count(*)::int as n from users where role = 'admin' and status = 'active' and id <> ${userId}`)) as [{ n: number }];
      if (n === 0) throw new ApiError(409, "last_admin", "at least one active admin must remain");
    }

    // ---- lists ----
    const s = serverHlc();
    const touched = new Set<string>();
    const gone: string[] = [];
    const mine = await q(sql`select id, list_id, role from list_members where user_id = ${userId} and deleted_at is null`);
    for (const m of mine) {
      if (m.role === "owner") {
        const [heir] = await q(sql`select id, user_id from list_members
          where list_id = ${m.list_id} and user_id <> ${userId} and deleted_at is null order by joined_at, id limit 1`);
        if (!heir) { gone.push(m.list_id); continue; }
        await tx.execute(sql`update lists set owner_id = ${heir.user_id}, seq = nextval('change_seq'), updated_at = now() where id = ${m.list_id}`);
        await tx.execute(sql`update list_members set role = 'owner', seq = nextval('change_seq'), updated_at = now(),
          hlc = hlc || ${JSON.stringify({ role: s })}::jsonb where id = ${heir.id}`);
      }
      // leave the list like DELETE /lists/:id/members/:userId does
      await tx.execute(sql`update list_members set deleted_at = now(), deleted_hlc = ${s}, seq = nextval('change_seq'), updated_at = now()
        where id = ${m.id}`);
      await tx.execute(sql`update tasks set assignee_id = null, seq = nextval('change_seq'), updated_at = now(),
        hlc = hlc || ${JSON.stringify({ assignee_id: s })}::jsonb
        where list_id = ${m.list_id} and assignee_id = ${userId} and deleted_at is null`);
      await tx.execute(sql`insert into list_removals (id, list_id, user_id) values (${randomUUID()}, ${m.list_id}, ${userId})`);
      touched.add(m.list_id);
    }
    // nobody else ever saw these: remove them outright, with a list that lost its membership rows somehow
    const dead = sql`select id from lists where id in (${gone.length ? sql.join(gone.map((g) => sql`${g}::uuid`), sql`, `) : sql`null`})
      or (owner_id = ${userId} and not exists (select 1 from list_members m where m.list_id = lists.id and m.deleted_at is null and m.user_id <> ${userId}))`;
    const deadIds = (await q(dead)).map((r) => r.id as string);
    if (deadIds.length) {
      const ids = sql.join(deadIds.map((g) => sql`${g}::uuid`), sql`, `);
      keys.push(...(await q(sql`select storage_key from attachments where list_id in (${ids})`)).map((r) => r.storage_key));
      for (const t of ["attachments", "completions", "task_tags", "tasks", "tags", "list_members", "list_removals"]) {
        await tx.execute(sql`delete from ${sql.identifier(t)} where list_id in (${ids})`);
      }
      await tx.execute(sql`delete from lists where id in (${ids})`);
      for (const g of deadIds) touched.delete(g);
    }

    // ---- calendars (D-096): like lists, a shared one passes to the member with the strongest role ----
    const calTouched = new Set<string>();
    const calGone: string[] = [];
    // CalDAV connections go with their credentials, whoever else sees the calendars (D-096)
    const accounts = (await q(sql`select id from caldav_accounts where user_id = ${userId}`)).map((r) => r.id as string);
    for (const c of await disconnectAccounts(tx, accounts)) calTouched.add(c);
    // the user's own invitations end (D-091): organizers see them go, their reminders on those events go too
    for (const r of await q(sql`update event_attendees set deleted_at = now(), deleted_hlc = ${s}, seq = nextval('change_seq'), updated_at = now()
        where user_id = ${userId} and deleted_at is null returning calendar_id`)) calTouched.add(r.calendar_id);
    await tx.execute(sql`delete from event_alarms where user_id = ${userId}`);
    for (const m of await q(sql`select m.id, m.calendar_id, m.role, c.kind from calendar_members m join calendars c on c.id = m.calendar_id
        where m.user_id = ${userId} and m.deleted_at is null`)) {
      // a subscription (and later a CalDAV connection) goes with its owner, shared or not (D-096): members get its
      // tombstone, and the purge after 30 days takes the rest; an unshared one is deleted below right away
      if (m.role === "owner" && m.kind !== "local") {
        await tx.execute(sql`update calendars set deleted_at = now(), deleted_hlc = ${s}, seq = nextval('change_seq'), updated_at = now()
          where id = ${m.calendar_id}`);
      } else if (m.role === "owner") {
        const [heir] = await q(sql`select id, user_id from calendar_members
          where calendar_id = ${m.calendar_id} and user_id <> ${userId} and deleted_at is null
          order by case role when 'write' then 0 when 'read' then 1 else 2 end, joined_at, id limit 1`);
        if (!heir) { calGone.push(m.calendar_id); continue; }
        await tx.execute(sql`update calendars set owner_id = ${heir.user_id}, seq = nextval('change_seq'), updated_at = now() where id = ${m.calendar_id}`);
        await tx.execute(sql`update calendar_members set role = 'owner', seq = nextval('change_seq'), updated_at = now(),
          hlc = hlc || ${JSON.stringify({ role: s })}::jsonb where id = ${heir.id}`);
        // the new owner sees private events in full now: send the calendar's events again
        await tx.execute(sql`update events set seq = nextval('change_seq') where calendar_id = ${m.calendar_id} and deleted_at is null`);
      }
      await tx.execute(sql`update calendar_members set deleted_at = now(), deleted_hlc = ${s}, seq = nextval('change_seq'), updated_at = now()
        where id = ${m.id}`);
      await tx.execute(sql`delete from event_alarms where calendar_id = ${m.calendar_id} and user_id = ${userId}`);
      await tx.execute(sql`insert into calendar_removals (id, calendar_id, user_id) values (${randomUUID()}, ${m.calendar_id}, ${userId})`);
      calTouched.add(m.calendar_id);
    }
    const deadCal = sql`select id from calendars where id in (${calGone.length ? sql.join(calGone.map((g) => sql`${g}::uuid`), sql`, `) : sql`null`})
      or (owner_id = ${userId} and not exists (select 1 from calendar_members m where m.calendar_id = calendars.id and m.deleted_at is null and m.user_id <> ${userId}))`;
    const deadCalIds = (await q(deadCal)).map((r) => r.id as string);
    if (deadCalIds.length) {
      const ids = sql.join(deadCalIds.map((g) => sql`${g}::uuid`), sql`, `);
      // events with attendees stay with each attendee as their own copy (D-096)
      for (const c of await copyForAttendees(tx, deadCalIds)) calTouched.add(c);
      for (const t of ["calendar_notices", "ics_feeds", "event_alarms", "event_attendees", "event_guests", "events", "calendar_members"]) {
        await tx.execute(sql`delete from ${sql.identifier(t)} where calendar_id in (${ids})`);
      }
      // removals for attendees (from the copy above) stay: their clients still have to forget the calendar
      await tx.execute(sql`delete from calendar_removals where calendar_id in (${ids}) and user_id = ${userId}`);
      await tx.execute(sql`delete from calendars where id in (${ids})`);
      await tx.execute(sql`delete from calendar_sources s where not exists (select 1 from calendars c where c.source_id = s.id)`);
      for (const g of deadCalIds) calTouched.delete(g);
    }

    // secret links stop working with the account, also those of calendars that passed to a member
    await tx.execute(sql`delete from ics_feeds where user_id = ${userId}`);
    await tx.execute(sql`delete from calendar_notices where user_id = ${userId}`);
    // booking pages and free time (D-108) stop with the account; the guests' details of its bookings go too
    await tx.execute(sql`update booking_types set deleted_at = now(), enabled = false where owner_id = ${userId} and deleted_at is null`);
    await tx.execute(sql`delete from booking_hosts where user_id = ${userId}`);
    await tx.execute(sql`delete from bookings where host_id = ${userId}`);
    await tx.execute(sql`delete from availability where user_id = ${userId}`);

    // ---- notes ----
    const noteUsers = new Set<string>();
    const colls = await q(sql`select id from note_collections where owner_id = ${userId}`);
    const heirs = new Map<string, string>(); // collection -> new owner
    for (const c of colls) {
      const members = await q(sql`select m.user_id from note_members m join users u on u.id = m.user_id
        where m.collection_id = ${c.id} and m.user_id <> ${userId} and u.status = 'active'
        order by m.role = 'editor' desc, u.created_at, u.id`);
      for (const r of members) noteUsers.add(r.user_id);
      if (members.length) {
        heirs.set(c.id, members[0]!.user_id);
        await tx.execute(sql`update note_collections set owner_id = ${members[0]!.user_id}, updated_at = now() where id = ${c.id}`);
        await tx.execute(sql`update note_members set role = 'owner' where collection_id = ${c.id} and user_id = ${members[0]!.user_id}`);
      } else {
        for (const r of await q(sql`select distinct s.user_id from note_shares s join note_nodes n on n.id = s.note_id
          where n.collection_id = ${c.id}`)) noteUsers.add(r.user_id);
        keys.push(...(await q(sql`select f.storage_key from note_files f join note_nodes n on n.id = f.note_id
          where n.collection_id = ${c.id}`)).map((r) => r.storage_key));
        await tx.execute(sql`delete from note_collections where id = ${c.id}`); // nodes, docs, files, shares, links cascade
      }
    }
    // property definitions a passed-on collection uses go with it (the first heir's, unless the name is taken there)
    for (const d of await q(sql`select id, name, is_global from note_properties where owner_id = ${userId}`)) {
      const linked = d.is_global ? [...heirs.keys()]
        : (await q(sql`select collection_id from note_property_collections where property_id = ${d.id}`)).map((r) => r.collection_id as string).filter((c) => heirs.has(c));
      const heir = linked.length ? heirs.get(linked[0]!)! : null;
      if (!heir) continue;
      const [clash] = await q(sql`select 1 from note_properties where owner_id = ${heir} and lower(name) = lower(${d.name})`);
      if (clash) continue;
      const theirs = linked.filter((c) => heirs.get(c) === heir);
      await tx.execute(sql`update note_properties set owner_id = ${heir}, is_global = false where id = ${d.id}`);
      await tx.execute(sql`delete from note_property_collections where property_id = ${d.id}`);
      for (const c of theirs) await tx.execute(sql`insert into note_property_collections (property_id, collection_id) values (${d.id}, ${c})`);
    }
    await tx.execute(sql`delete from note_properties where owner_id = ${userId}`);
    for (const r of await q(sql`select distinct m.user_id from note_members m where m.collection_id in
      (select collection_id from note_members where user_id = ${userId})`)) noteUsers.add(r.user_id);
    await tx.execute(sql`update note_links set revoked_at = now() where revoked_at is null and created_by = ${userId}`);
    await tx.execute(sql`delete from note_members where user_id = ${userId}`);
    await tx.execute(sql`delete from note_shares where user_id = ${userId}`);
    noteUsers.delete(userId);

    // ---- sign-in and the account itself ----
    const devs = await q(sql`update devices set revoked_at = coalesce(revoked_at, now()), refresh_token_hash = null,
      push_provider = null, push_token = null, name = '' where user_id = ${userId} returning id`);
    await tx.execute(sql`delete from auth_tokens where user_id = ${userId}`);
    await tx.execute(sql`delete from dav_profile_links where user_id = ${userId}`);
    await tx.execute(sql`delete from login_failures where user_id = ${userId}`);
    await tx.execute(sql`update users set status = 'deleted', role = 'user', display_name = ${DELETED_NAME}, email = null,
      email_verified_at = null, password_hash = null, oidc_issuer = null, oidc_sub = null, prefs = '{}'::jsonb,
      failed_logins = 0, failed_since = null, locked_until = null, last_seen_at = null where id = ${userId}`);
    return { devices: devs.map((d) => d.id as string), listIds: [...touched], calendarIds: [...calTouched], noteUsers: [...noteUsers] };
  });

  // the rows are gone, so a file left behind here would only wait for sweepOrphans
  const root = path.resolve(dataDir, "attachments");
  for (const k of keys) {
    const p = path.resolve(root, k);
    if (p.startsWith(root + path.sep)) await rm(p, { force: true }).catch(() => {});
  }
  return out;
}
