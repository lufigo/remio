import { Hocuspocus } from "@hocuspocus/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import * as Y from "yjs";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { devices, noteDocs, noteNodes, users } from "../../db/schema.js";
import { AT_COOKIE, parseCookies } from "../../lib/cookies.js";
import { resolveAuth, type AuthInfo } from "../../plugins/auth.js";
import { noteAccess } from "./access.js";
import { plainText } from "./ytext.js";

type Ctx = { auth: AuthInfo; nodeId: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// headers are a Headers object or a plain Node object, depending on the transport
const header = (h: any, k: string): string | undefined => (typeof h?.get === "function" ? h.get(k) ?? undefined : h?.[k]);

async function stillValid(db: Db, a: AuthInfo) {
  const [r] = await db.select({ id: devices.id }).from(devices).innerJoin(users, eq(users.id, devices.userId))
    .where(and(eq(devices.id, a.deviceId), eq(users.id, a.userId), isNull(devices.revokedAt), eq(users.status, "active")));
  return !!r;
}

/**
 * Live editing of one note per Yjs document (D-055, D-060). Hocuspocus lives inside this process, state in Postgres.
 * The browser cannot send our CSRF header on a WebSocket, so the Origin must match the public URL instead.
 */
export function collabRoutes(app: FastifyInstance, o: { db: Db; config: Config }) {
  const { db, config } = o;
  const origin = new URL(config.PUBLIC_URL).origin;

  const hp = new Hocuspocus({
    quiet: true,
    debounce: 1500, maxDebounce: 8000,
    async onAuthenticate({ documentName, requestHeaders, connectionConfig }) {
      if (header(requestHeaders, "origin") !== origin) throw new Error("forbidden");
      const token = parseCookies(header(requestHeaders, "cookie"))[AT_COOKIE];
      const auth = token ? await resolveAuth(db, config.TOKEN_SIGNING_KEY, token) : null;
      if (!auth || !UUID.test(documentName)) throw new Error("forbidden");
      let role;
      try { ({ role } = await noteAccess(db, auth.userId, documentName)); } catch { throw new Error("forbidden"); }
      connectionConfig.readOnly = role === "viewer";
      return { auth, nodeId: documentName } satisfies Ctx;
    },
    async onLoadDocument({ document, documentName }) {
      const [row] = await db.select({ state: noteDocs.state }).from(noteDocs).where(eq(noteDocs.nodeId, documentName));
      if (row) Y.applyUpdate(document, row.state);
      return document;
    },
    async onStoreDocument({ document, documentName }) {
      const state = Buffer.from(Y.encodeStateAsUpdate(document));
      const text = plainText(document);
      await db.transaction(async (tx) => {
        // a note deleted while open must not get a doc row back
        const [n] = await tx.select({ id: noteNodes.id }).from(noteNodes).where(eq(noteNodes.id, documentName)).for("update");
        if (!n) return;
        await tx.insert(noteDocs).values({ nodeId: documentName, state, text })
          .onConflictDoUpdate({ target: noteDocs.nodeId, set: { state, text, updatedAt: sql`now()` } });
        await tx.update(noteNodes).set({ updatedAt: new Date() }).where(eq(noteNodes.id, documentName));
      });
    },
  });

  // logout, block, revoke and token expiry close the socket; the client reconnects and is checked again
  const sweep = setInterval(async () => {
    for (const doc of [...hp.documents.values()]) for (const c of doc.getConnections()) {
      const a = (c.context as Ctx | undefined)?.auth;
      if (!a) continue;
      const live = a.exp * 1000 > Date.now() && (await stillValid(db, a).catch(() => true));
      if (!live) c.close?.();
    }
  }, 30_000);
  sweep.unref();
  app.addHook("onClose", async () => {
    clearInterval(sweep);
    hp.flushPendingStores();
    for (let i = 0; i < 50 && hp.getDocumentsCount() > 0; i++) await new Promise((r) => setTimeout(r, 100));
  });

  app.get("/notes/ws", { websocket: true }, (socket, req) => {
    // Hocuspocus 4 leaves the wiring of messages and close to the host server
    const cc = hp.handleConnection(socket as never, req.raw as never);
    socket.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => cc.handleMessage(new Uint8Array(Array.isArray(data) ? Buffer.concat(data) : (data as Buffer))));
    socket.on("close", (code: number, reason: Buffer) => cc.handleClose({ code, reason: String(reason) }));
    socket.on("pong", () => cc.touch());
  });
  return hp;
}
