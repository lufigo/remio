import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrate.js";

const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
await runMigrations(pool);

const app = buildApp(pool);
await app.listen({ port: config.PORT, host: "0.0.0.0" });
