import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import type { Pool } from "pg";
import { ZodError } from "zod";
import type { Config } from "./config.js";
import { createDb } from "./db/index.js";
import { ApiError } from "./lib/errors.js";
import type { Oidc } from "./lib/oidc.js";
import { startJobs } from "./jobs/scheduler.js";
import type { Pusher } from "./lib/push/index.js";
import { eventRoutes } from "./modules/sync/events.js";
import { Notifier } from "./modules/sync/notifier.js";
import { authenticate } from "./plugins/auth.js";
import { authRoutes } from "./modules/auth/routes.js";
import { attachmentRoutes } from "./modules/attachments/routes.js";
import { listRoutes } from "./modules/lists/routes.js";
import { meRoutes } from "./modules/me/routes.js";
import { syncRoutes } from "./modules/sync/routes.js";

export type Deps = { pool: Pick<Pool, "query"> & Partial<Pool>; config: Config; oidc: Oidc; pusher?: Pusher; quiet?: boolean; jobs?: boolean };

export async function buildApp({ pool, config, oidc, pusher, quiet, jobs }: Deps) {
  const app = Fastify({
    logger: quiet ? false : {
      redact: ["req.headers.authorization", "req.headers.cookie"],
      // drop query strings: OIDC code/state must never reach the logs
      serializers: { req: (r) => ({ method: r.method, url: r.url.split("?")[0], remoteAddress: r.ip }) },
    },
    bodyLimit: 1024 * 1024, // JSON 1 MB, see SERVER.md
    trustProxy: config.TRUST_PROXY,
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof ApiError) return reply.code(err.status).send({ code: err.code, message: err.message });
    if (err instanceof ZodError) return reply.code(400).send({ code: "validation", message: "Invalid request" });
    if (err.statusCode === 429) return reply.code(429).send({ code: "rate_limited", message: "Too many requests" });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ code: "bad_request", message: "Bad request" });
    req.log.error(err);
    return reply.code(500).send({ code: "internal", message: "Internal error" });
  });

  await app.register(rateLimit, { global: false });

  const health = async (_req: unknown, reply: any) => {
    try {
      await pool.query("select 1");
      return { status: "ok" };
    } catch {
      return reply.code(503).send({ status: "db_unavailable" });
    }
  };
  app.get("/health", health);

  const db = createDb(pool as Pool);
  const auth = authenticate(db, config.TOKEN_SIGNING_KEY);
  const notifier = new Notifier(db, pusher, { minPushGapMs: config.PUSH_MIN_GAP_MS, log: app.log });
  app.addHook("onClose", async () => notifier.close());
  if (jobs && pusher) {
    const stop = startJobs([{ name: "push-credentials", everyMs: 24 * 3600_000, run: () => pusher.check() }], app.log);
    app.addHook("onClose", async () => stop());
  }
  await app.register(async (v1) => {
    v1.get("/health", health);
    authRoutes(v1, { db, config, oidc, notifier, authenticate: auth });
    meRoutes(v1, { db, notifier, authenticate: auth });
    syncRoutes(v1, { db, config, notifier, authenticate: auth });
    eventRoutes(v1, { notifier, authenticate: auth });
    listRoutes(v1, { db, notifier, authenticate: auth });
    attachmentRoutes(v1, { db, config, notifier, authenticate: auth });
  }, { prefix: "/api/v1" });

  return app;
}
