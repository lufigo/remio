import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { authTokens } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";

export type LinkKind = "invite" | "reset" | "verify";
export const TTL_MS: Record<LinkKind, number> = { invite: 7 * 86400_000, reset: 24 * 3600_000, verify: 24 * 3600_000 };
type Tx = Pick<Db, "insert" | "update" | "select">;

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * New one-time link. Older unused links of the same kind for the same user stop working, so only the latest
 * reset or verification link is valid.
 */
export async function createLink(db: Tx, a: { kind: LinkKind; userId?: string; email?: string; name?: string | null; createdBy?: string }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_MS[a.kind]);
  if (a.userId) {
    await db.update(authTokens).set({ usedAt: new Date() })
      .where(and(eq(authTokens.kind, a.kind), eq(authTokens.userId, a.userId), isNull(authTokens.usedAt)));
  }
  const [row] = await db.insert(authTokens).values({
    id: randomUUID(), kind: a.kind, tokenHash: hashOf(token), userId: a.userId ?? null,
    email: a.email ?? null, name: a.name ?? null, createdBy: a.createdBy ?? null, expiresAt,
  }).returning({ id: authTokens.id });
  return { id: row!.id, token, expiresAt };
}

const live = (kind: LinkKind, token: string) =>
  and(eq(authTokens.kind, kind), eq(authTokens.tokenHash, hashOf(token)), isNull(authTokens.usedAt), gt(authTokens.expiresAt, sql`now()`));

/** Reads a valid link without using it up (the invitation page shows the address first). */
export async function peekLink(db: Tx, kind: LinkKind, token: string) {
  const [row] = await db.select().from(authTokens).where(live(kind, token));
  if (!row) throw new ApiError(400, "invalid_token");
  return row;
}

/** Uses the link up atomically: a second use, an expired or unknown link is `400 invalid_token`. */
export async function consumeLink(db: Tx, kind: LinkKind, token: string) {
  const [row] = await db.update(authTokens).set({ usedAt: new Date() }).where(live(kind, token)).returning();
  if (!row) throw new ApiError(400, "invalid_token");
  return row;
}

/** The token travels in the URL fragment: it never reaches server logs or a Referer header. */
export const linkUrl = (c: Config, kind: LinkKind, token: string) => `${c.PUBLIC_URL.replace(/\/$/, "")}/#/${kind}/${token}`;

const host = (c: Config) => new URL(c.PUBLIC_URL).host;

/** Plain-text emails in Czech and English (the server does not know the recipient's language). */
export function linkMail(c: Config, kind: LinkKind, url: string, o: { inviter?: string } = {}) {
  const h = host(c);
  switch (kind) {
    case "invite":
      return {
        subject: `Pozvánka do remia / Invitation to remio (${h})`,
        text: `${o.inviter ?? "Správce"} tě zve do remia na ${h}. Nastav si heslo zde (odkaz platí 7 dní a jde použít jednou):\n${url}\n\n`
          + `${o.inviter ?? "The administrator"} invites you to remio at ${h}. Set your password here (valid for 7 days, single use):\n${url}\n`,
      };
    case "reset":
      return {
        subject: `Nové heslo do remia / New remio password (${h})`,
        text: `Nastav si nové heslo zde (odkaz platí 24 hodin):\n${url}\n\nPokud jsi o nové heslo nežádal, e-mail ignoruj.\n\n`
          + `Set a new password here (valid for 24 hours):\n${url}\n\nIf you did not ask for it, ignore this email.\n`,
      };
    case "verify":
      return {
        subject: `Ověř e-mail pro remio / Verify your email for remio (${h})`,
        text: `Potvrď svou adresu otevřením odkazu (platí 24 hodin):\n${url}\n\nConfirm your address by opening this link (valid for 24 hours):\n${url}\n`,
      };
  }
}
