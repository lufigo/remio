import type { FastifyInstance } from "fastify";
import type { Notifier } from "./notifier.js";

/** SSE: only `{seq}` hints, the client then pulls (SYNC.md). Closes at token expiry so the client reconnects with a fresh token. */
export function eventRoutes(app: FastifyInstance, o: { notifier: Notifier; authenticate: any }) {
  app.get("/sync/events", { preHandler: o.authenticate }, async (req, reply) => {
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "content-type": "text/event-stream", "cache-control": "no-cache, no-transform",
      connection: "keep-alive", "x-accel-buffering": "no",
    });
    const write = (s: string) => { if (!raw.writableEnded) raw.write(s); };
    const hint = (seq: number) => write(`event: seq\ndata: ${JSON.stringify({ seq })}\n\n`);

    let unsubscribe = () => {};
    const heartbeat = setInterval(() => write(": ping\n\n"), 25_000); // keeps proxies from closing an idle stream
    const expiry = setTimeout(() => end(), Math.max(0, req.auth.exp * 1000 - Date.now()));
    const end = () => {
      unsubscribe(); clearInterval(heartbeat); clearTimeout(expiry);
      if (!raw.writableEnded) raw.end();
    };
    req.raw.on("close", end);
    unsubscribe = o.notifier.subscribe(req.auth.userId, {
      deviceId: req.auth.deviceId, send: hint, close: end,
      notes: () => write("event: notes\ndata: {}\n\n"),
    });
    write("retry: 5000\n\n");
    hint(await o.notifier.currentSeq()); // catches the client up after any gap
  });
}
