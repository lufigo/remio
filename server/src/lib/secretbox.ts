import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Encryption of what the server keeps for others outside remio: subscription addresses (which may carry a secret
 * token) and later CalDAV passwords (D-100). AES-256-GCM with a key that never sits in the database, so a database
 * backup alone reveals nothing. The key is `CALENDAR_KEY_FILE` (in `secrets/`, read-only in Docker); without it the
 * server makes one in DATA_DIR on first use. Losing the key means entering the addresses again.
 */
export type SecretBox = { seal: (plain: string) => string; open: (sealed: string) => string };

export function loadKey(o: { keyFile?: string; dataDir: string }): Buffer {
  const read = (p: string) => {
    const k = Buffer.from(readFileSync(p, "utf8").trim(), "base64");
    if (k.length !== 32) throw new Error(`${p} must hold 32 bytes in base64`);
    return k;
  };
  if (o.keyFile && existsSync(o.keyFile)) return read(o.keyFile);
  const own = path.join(o.dataDir, "calendar.key");
  if (existsSync(own)) return read(own);
  mkdirSync(o.dataDir, { recursive: true });
  writeFileSync(own, randomBytes(32).toString("base64") + "\n", { mode: 0o600, flag: "wx" });
  return read(own);
}

export function secretBox(key: Buffer): SecretBox {
  return {
    seal(plain) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
      return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
    },
    open(sealed) {
      if (!sealed.startsWith("v1.")) throw new Error("unknown format");
      const b = Buffer.from(sealed.slice(3), "base64");
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    },
  };
}

/** A lookup key for a secret that must not be stored in the clear: keyed, so the hash cannot be checked against guesses. */
export const keyedHash = (key: Buffer, s: string) => createHmac("sha256", key).update(s).digest("hex");
