import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { createMailer } from "./lib/mail.js";
import { createOidc } from "./lib/oidc.js";
import { createPusher } from "./lib/push/index.js";
import { createDb } from "./db/index.js";

const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
await runMigrations(pool);
// accounts from before D-075 only stored the subject; they belong to the provider configured now
if (config.OIDC_ISSUER) await pool.query("update users set oidc_issuer = $1 where oidc_issuer is null and oidc_sub is not null", [config.OIDC_ISSUER]);

const app = await buildApp({ pool, config, oidc: createOidc(config), mailer: createMailer(config), pusher: createPusher(config, { db: createDb(pool) }), jobs: true });
await app.listen({ port: config.PORT, host: "0.0.0.0" });
