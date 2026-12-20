import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/index.js";
import { calendarMembers, calendars, users } from "../../db/schema.js";
import { serverHlc } from "../../lib/hlc.js";

const NAME = { cs: "Osobní", en: "Personal" } as const;

/**
 * Every account starts with one calendar (D-096), made on its first calendar pull. A flag in prefs makes it
 * once: an owner who deletes it later is not given a new one.
 */
export async function ensureDefaultCalendar(db: Db, userId: string) {
  const [u] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, userId));
  const prefs = (u?.prefs ?? {}) as { locale?: "cs" | "en"; calendar_init?: boolean };
  if (!u || prefs.calendar_init) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2)`); // assigns seq, same lock as every sync write
    // re-read under the lock: two devices pulling at once make one calendar
    const [again] = await tx.select({ prefs: users.prefs }).from(users).where(eq(users.id, userId)).for("update");
    if ((again?.prefs as { calendar_init?: boolean } | undefined)?.calendar_init) return;
    const id = randomUUID();
    const s = serverHlc();
    await tx.insert(calendars).values({
      id, ownerId: userId, name: NAME[prefs.locale ?? "cs"] ?? NAME.cs, color: "blue", icon: "calendar", position: "a0",
      hlc: { name: s, color: s, icon: s, position: s, kind: s },
    });
    await tx.insert(calendarMembers).values({
      id: randomUUID(), calendarId: id, userId, role: "owner", position: "a0",
      hlc: { user_id: s, role: s, position: s, joined_at: s, hidden: s, color: s, default_alarms: s, notify_changes: s },
    });
    await tx.update(users).set({ prefs: sql`${users.prefs} || '{"calendar_init": true}'::jsonb` }).where(eq(users.id, userId));
  });
}
