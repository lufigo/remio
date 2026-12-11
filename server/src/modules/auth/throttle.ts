import { sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";

/**
 * Failed-password throttling (D-075). Five misses from one client address lock that address out of the account
 * for 15 minutes, so a stranger who knows the email cannot lock the owner out. A high account-wide cap still stops
 * guessing spread over many addresses. Counters change in single statements, so parallel attempts all count.
 */
export const PAIR_MAX = 5;
export const ACCOUNT_MAX = 100; // per hour, over all addresses
const LOCK = sql`interval '15 minutes'`;
type Q = Pick<Db, "execute">;

export async function isLocked(db: Q, userId: string, ip: string, accountLockedUntil: Date | null) {
  if (accountLockedUntil && accountLockedUntil > new Date()) return true;
  const r = await db.execute(sql`select 1 from login_failures where user_id = ${userId} and ip = ${ip} and locked_until > now()`);
  return r.rows.length > 0;
}

/** Counts one failed password; returns whether this address or the whole account just got locked. */
export async function recordFailure(db: Q, userId: string, ip: string) {
  const pair = (await db.execute(sql`
    insert into login_failures as f (user_id, ip, failures, since) values (${userId}, ${ip}, 1, now())
    on conflict (user_id, ip) do update set
      failures = case when f.since < now() - ${LOCK} then 1 else f.failures + 1 end,
      since = case when f.since < now() - ${LOCK} then now() else f.since end
    returning failures`)).rows[0] as { failures: number };
  if (pair.failures >= PAIR_MAX) {
    await db.execute(sql`update login_failures set failures = 0, since = now(), locked_until = now() + ${LOCK}
      where user_id = ${userId} and ip = ${ip}`);
  }
  const acc = (await db.execute(sql`
    update users set
      failed_logins = case when failed_since is null or failed_since < now() - interval '1 hour' then 1 else failed_logins + 1 end,
      failed_since = case when failed_since is null or failed_since < now() - interval '1 hour' then now() else failed_since end
    where id = ${userId} returning failed_logins`)).rows[0] as { failed_logins: number } | undefined;
  if (acc && acc.failed_logins >= ACCOUNT_MAX) {
    await db.execute(sql`update users set failed_logins = 0, failed_since = null, locked_until = now() + ${LOCK} where id = ${userId}`);
  }
  return { pair: pair.failures >= PAIR_MAX, account: !!acc && acc.failed_logins >= ACCOUNT_MAX };
}

/** After a successful sign-in from this address. */
export const clearAddress = (db: Q, userId: string, ip: string) =>
  db.execute(sql`delete from login_failures where user_id = ${userId} and ip = ${ip}`);

/** After a new password: every lock and counter of the account goes. */
export async function clearAll(db: Q, userId: string) {
  await db.execute(sql`delete from login_failures where user_id = ${userId}`);
  await db.execute(sql`update users set failed_logins = 0, failed_since = null, locked_until = null where id = ${userId}`);
}
