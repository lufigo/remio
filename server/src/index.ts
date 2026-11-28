import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { createOidc } from "./lib/oidc.js";
import { createPusher } from "./lib/push/index.js";

const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
await runMigrations(pool);

const app = await buildApp({ pool, config, oidc: createOidc(config), pusher: createPusher(config), jobs: true });
await app.listen({ port: config.PORT, host: "0.0.0.0" });
