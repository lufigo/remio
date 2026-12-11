import { hash, verify } from "@node-rs/argon2";

// Argon2id with the OWASP minimum (19 MiB, 2 passes, 1 lane), D-075.
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200; // Argon2 takes any length; the cap only stops absurd request bodies

export const hashPassword = (pw: string) => hash(pw, OPTS);

// Verified for unknown emails too, so a failed login takes the same time whether the account exists or not.
let dummy: Promise<string> | undefined;

export async function checkPassword(stored: string | null | undefined, pw: string): Promise<boolean> {
  const target = stored ?? (await (dummy ??= hash("remio-no-such-account", OPTS)));
  const ok = await verify(target, pw).catch(() => false);
  return ok && !!stored;
}
