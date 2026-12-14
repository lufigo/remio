import { createECDH, createCipheriv, createPrivateKey, createSign, hkdfSync, randomBytes } from "node:crypto";

// Web Push message encryption (RFC 8291 with RFC 8188 aes128gcm) and VAPID (RFC 8292), used for UnifiedPush (D-086).

const b64u = (b: Buffer) => b.toString("base64url");
const RS = 4096;

/** The receiver's keys from its subscription: uncompressed P-256 public key (65 bytes) and the 16-byte auth secret. */
export type Receiver = { p256dh: string; auth: string };

/**
 * Encrypts one message for one receiver. `asPrivate` and `salt` are only fixed in tests (RFC 8291 Appendix A),
 * otherwise each message gets a fresh key pair and salt.
 */
export function encrypt(plaintext: Buffer, to: Receiver, fixed?: { asPrivate: Buffer; salt: Buffer }) {
  const uaPublic = Buffer.from(to.p256dh, "base64url");
  const authSecret = Buffer.from(to.auth, "base64url");
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) throw new Error("invalid receiver keys");
  if (plaintext.length > RS - 17 - 1) throw new Error("message too long for one record");

  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.asPrivate); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RS, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

/** A VAPID key pair from its 32-byte private scalar (base64url), as stored in app_settings. */
export function vapidKey(privateB64: string) {
  const d = Buffer.from(privateB64, "base64url");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(d);
  const pub = ecdh.getPublicKey();
  const key = createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
  });
  return { publicKey: b64u(pub), key };
}

export const newVapidPrivate = () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return b64u(ecdh.getPrivateKey());
};

/** `Authorization` header value for an endpoint (RFC 8292): a JWT for its origin, valid 12 hours. */
export function vapidAuth(v: ReturnType<typeof vapidKey>, endpoint: string, subject: string, now = Date.now()) {
  const enc = (o: object) => b64u(Buffer.from(JSON.stringify(o)));
  const body = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = createSign("SHA256").update(body).sign({ key: v.key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${body}.${b64u(sig)}, k=${v.publicKey}`;
}
