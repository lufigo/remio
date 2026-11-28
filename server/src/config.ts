import { z } from "zod";

// Reject placeholders copied from .env.example, and plain http except on localhost (D-022).
const secret = (min = 1) =>
  z.string().min(min).refine((v) => !v.includes("change-me"), "placeholder value, set a real secret");
const httpsUrl = z.string().url().refine((v) => {
  const u = new URL(v);
  return u.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}, "must use https (http only for localhost)");

const schema = z.object({
  PORT: z.coerce.number().default(3000),
  // true only behind a trusted reverse proxy (Caddy), so req.ip and rate limits use the real client address
  TRUST_PROXY: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  EXPORT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5), // exports are heavy, per minute and address
  SYNC_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  DATABASE_URL: z.string().url(),
  PUBLIC_URL: httpsUrl,
  OIDC_ISSUER: httpsUrl,
  OIDC_CLIENT_ID: z.string().min(1),
  OIDC_CLIENT_SECRET: secret(),
  TOKEN_SIGNING_KEY: secret(32),
  DATA_DIR: z.string().default("/data"),
  WEB_DIR: z.string().default("/app/web"), // static web client and administration
  MAX_ATTACHMENT_BYTES: z.coerce.number().default(26214400),
  // push (D-021), optional until stage 5
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  APNS_KEY_FILE: z.string().optional(),
  APNS_BUNDLE_ID: z.string().optional(),
  APNS_SANDBOX: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // at most one silent push per device in this window; changes inside it collapse into one
  PUSH_MIN_GAP_MS: z.coerce.number().int().min(0).default(30000),
  FCM_SERVICE_ACCOUNT_FILE: z.string().optional(),
});

const apnsKeys = ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_KEY_FILE", "APNS_BUNDLE_ID"] as const;
export type Config = z.infer<typeof schema>;

/** Throws with a readable message on invalid env, so the process fails at startup. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const partial = apnsKeys.filter((k) => env[k]).length % apnsKeys.length !== 0;
  if (partial) throw new Error(`Invalid configuration: ${apnsKeys.join(", ")} must be set together`);
  const r = schema.safeParse(env);
  if (!r.success) {
    const bad = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid configuration: ${bad}`);
  }
  return r.data;
}
