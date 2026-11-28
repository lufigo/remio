import Fastify from "fastify";
import type { Pool } from "pg";

export function buildApp(pool: Pick<Pool, "query">) {
  const app = Fastify({
    logger: { redact: ["req.headers.authorization", "req.headers.cookie"] },
    bodyLimit: 1024 * 1024, // JSON 1 MB, see SERVER.md
  });

  app.get("/health", async (_req, reply) => {
    try {
      await pool.query("select 1");
      return { status: "ok" };
    } catch {
      return reply.code(503).send({ status: "db_unavailable" });
    }
  });

  return app;
}
