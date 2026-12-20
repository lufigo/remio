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
  // "true" trusts every hop, so a client can choose its own address in X-Forwarded-For; behind one proxy use "1",
  // or the proxy's addresses separated by commas
  TRUST_PROXY: z.string().regex(/^(true|false|\d+|[0-9a-fA-F.:/,\s]+)$/).default("false")
    .transform((v): boolean | number | string => v === "true" ? true : v === "false" ? false : /^\d+$/.test(v) ? Number(v) : v),
  EXPORT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5), // exports are heavy, per minute and address
  SYNC_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  SUBSCRIBE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10), // calendar subscriptions: each one downloads a file
  BOOKING_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10), // bookings per address in 10 minutes: each one sends e-mail (D-108)
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  DATABASE_URL: z.string().url(),
  PUBLIC_URL: httpsUrl,
  // OIDC is optional (D-075): all three or none; without it only local accounts exist
  OIDC_ISSUER: httpsUrl.optional(),
  OIDC_CLIENT_ID: z.string().min(1).optional(),
  OIDC_CLIENT_SECRET: secret().optional(),
  OIDC_NAME: z.string().min(1).max(40).default("SSO"), // button text: "Sign in with <name>"
  // SMTP is optional (D-075): invitations, email verification and password reset links by email.
  // Port 465 is TLS from the start, any other port must upgrade with STARTTLS (D-022).
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: secret().optional(),
  SMTP_FROM: z.string().min(3).optional(),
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
  // push relay (D-084): used for a platform without its own keys above; the token comes from the relay account page
  PUSH_RELAY_TOKEN: z.string().regex(/^rr_[\w-]{43}$/, "relay token has the form rr_…").optional(),
  PUSH_RELAY_URL: httpsUrl.default("https://push.remio.bitori.cz"),
  // UnifiedPush endpoints must be public https addresses (D-086); hosts listed here may be private (ntfy on the LAN)
  // key of the calendar's secrets (subscription addresses, CalDAV passwords, D-100); without the file one is made in DATA_DIR
  CALENDAR_KEY_FILE: z.string().default("/secrets/calendar.key"),
  UNIFIEDPUSH_ALLOW_HOSTS: z.string().default("").transform((v) => v.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)),
});

const apnsKeys = ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_KEY_FILE", "APNS_BUNDLE_ID"] as const;
const oidcKeys = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET"] as const;
const together = (env: NodeJS.ProcessEnv, keys: readonly string[]) => keys.filter((k) => env[k]).length % keys.length === 0;
export type Config = z.infer<typeof schema>;
export const oidcEnabled = (c: Config) => !!(c.OIDC_ISSUER && c.OIDC_CLIENT_ID && c.OIDC_CLIENT_SECRET);

/** Throws with a readable message on invalid env, so the process fails at startup. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  for (const keys of [apnsKeys, oidcKeys]) {
    if (!together(env, keys)) throw new Error(`Invalid configuration: ${keys.join(", ")} must be set together`);
  }
  if (env.SMTP_HOST && !env.SMTP_FROM) throw new Error("Invalid configuration: SMTP_FROM is required with SMTP_HOST");
  if (!!env.SMTP_USER !== !!env.SMTP_PASSWORD) throw new Error("Invalid configuration: SMTP_USER and SMTP_PASSWORD must be set together");
  const r = schema.safeParse(env);
  if (!r.success) {
    const bad = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid configuration: ${bad}`);
  }
  return r.data;
}
