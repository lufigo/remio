import { eq } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { appSettings } from "../../db/schema.js";
import { newVapidPrivate, vapidKey } from "./webpush.js";

const KEY = "push.vapid_private"; // not in the admin settings whitelist, never sent to a client

/** The server's VAPID private key (D-086), created on first use. Concurrent first calls agree on one key. */
export async function vapidPrivate(db: Db) {
  const read = async () => (await db.select({ v: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY)))[0]?.v;
  const have = await read();
  if (have) return have;
  await db.insert(appSettings).values({ key: KEY, value: newVapidPrivate() }).onConflictDoNothing();
  return (await read())!;
}

export const vapidPublic = async (db: Db) => vapidKey(await vapidPrivate(db)).publicKey;
