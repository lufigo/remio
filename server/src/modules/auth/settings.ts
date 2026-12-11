import { inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { appSettings } from "../../db/schema.js";

/** Instance switches an admin flips in the administration (D-075). */
export type AuthSettings = { local: boolean; registration: boolean; verifyEmail: boolean };
const KEYS = { local: "auth_local", registration: "auth_registration", verifyEmail: "auth_verify_email" } as const;
const DEFAULTS: AuthSettings = { local: true, registration: false, verifyEmail: false };

/**
 * Effective values: local accounts cannot be off without OIDC (nobody could sign in), and email verification
 * needs SMTP (the link could not be delivered).
 */
export async function authSettings(db: Db, o: { oidc: boolean; mail: boolean }): Promise<AuthSettings> {
  const rows = await db.select().from(appSettings).where(inArray(appSettings.key, Object.values(KEYS)));
  const get = (k: keyof AuthSettings) => {
    const r = rows.find((x) => x.key === KEYS[k]);
    return r ? r.value === "on" : DEFAULTS[k];
  };
  return { local: get("local") || !o.oidc, registration: get("registration"), verifyEmail: get("verifyEmail") && o.mail };
}

export async function setAuthSettings(db: Db, patch: Partial<AuthSettings>) {
  for (const [k, v] of Object.entries(patch) as [keyof AuthSettings, boolean | undefined][]) {
    if (v === undefined) continue;
    const value = v ? "on" : "off";
    await db.insert(appSettings).values({ key: KEYS[k], value })
      .onConflictDoUpdate({ target: appSettings.key, set: { value } });
  }
}

export const userCount = async (db: Pick<Db, "execute">) =>
  ((await db.execute(sql`select count(*)::int as n from users`)).rows[0] as { n: number }).n;

