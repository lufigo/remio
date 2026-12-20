import { sql, type SQL } from "drizzle-orm";

/**
 * Private events (D-091) and occurrence overrides (D-101). An override keeps only what it changed, so its privacy
 * comes from the master unless it set `private` itself, and its creator is always the master's. Every place that
 * hides someone else's private event (pull, push, search, links, feeds, import) decides by these rules.
 */
type Ev = { private?: boolean | null; createdBy?: string | null; hlc?: Record<string, string> | null };

export const effectivePrivate = (row: Ev, master?: Ev | null) =>
  !!(master && !("private" in (row.hlc ?? {})) ? master.private : row.private);

export const effectiveCreator = (row: Ev, master?: Ev | null) => (master ?? row).createdBy ?? null;

/** Someone else's private event in a calendar the user does not own: they see it only as busy time and cannot change it. */
export const hiddenFrom = (row: Ev, master: Ev | null | undefined, userId: string, role: string | undefined) =>
  role !== "owner" && effectivePrivate(row, master) && effectiveCreator(row, master) !== userId;

/** SQL twin of `hiddenFrom` negated, for an event aliased `e` and the user's membership row aliased `m`. */
export const eventContentVisible = (userId: string): SQL => sql`(m.role <> 'busy' and (m.role = 'owner'
  or not coalesce((select s.private from events s where s.id = e.series_id and (e.hlc -> 'private') is null), e.private)
  or coalesce((select s.created_by from events s where s.id = e.series_id), e.created_by) = ${userId}))`;
