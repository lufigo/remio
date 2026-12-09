import { Hocuspocus } from "@hocuspocus/server";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { noteDocs } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { noteAccess } from "./access.js";
import { plainText } from "./text.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// shortcut: no cap on the size of a note's state, a client can grow one without bound; add a limit when notes get shared widely
/** Lets the tree and sharing routes ask the WebSocket side to re-check who may still be connected (set by noteSocketRoutes). */
export type LiveAccess = { revalidate: () => void };
export const liveAccess = (): LiveAccess => ({ revalidate: () => {} });

export function noteSocketRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any; live: LiveAccess }) {
  const { db } = o;
  const collab = new Hocuspocus<{ userId: string }>({
    quiet: true,
    debounce: 2000, // a burst of typing is one write, at most 10 s old; the last client leaving stores at once
    maxDebounce: 10_000,
    async onConnect({ documentName, context, connectionConfig }) {
      const a = UUID.test(documentName) ? await noteAccess(db, context.userId, documentName) : null;
      if (!a || a.kind !== "note" || a.trashed) throw new Error("forbidden");
      if (a.role === "viewer") connectionConfig.readOnly = true;
    },
    async onLoadDocument({ document, documentName }) {
      const [row] = await db.select({ state: noteDocs.state }).from(noteDocs).where(eq(noteDocs.noteId, documentName));
      if (row) Y.applyUpdate(document, row.state);
    },
    async onStoreDocument({ document, documentName }) {
      const state = Buffer.from(Y.encodeStateAsUpdate(document));
      const text = plainText(document);
      try {
        await db.insert(noteDocs).values({ noteId: documentName, state, text })
          .onConflictDoUpdate({ target: noteDocs.noteId, set: { state, text, updatedAt: new Date() } });
      } catch (e) {
        // the note was purged while still open: nothing left to store, and retrying would pin the document in memory
        if ((e as { cause?: { code?: string } }).cause?.code !== "23503") throw e;
      }
    },
  });

  // After a change of access (membership, share, trash, move out) every open connection is checked again; one that lost its
  // note or changed between read and write is closed, and the client's reconnect gets the new decision from onConnect.
  let checking: Promise<void> | null = null, again = false;
  o.live.revalidate = () => {
    if (checking) { again = true; return; }
    checking = (async () => {
      do {
        again = false;
        for (const doc of [...collab.documents.values()]) {
          for (const c of doc.getConnections()) {
            const a = await noteAccess(db, c.context.userId, doc.name).catch(() => undefined);
            if (a === undefined) continue; // database trouble: keep the connection, the next change checks again
            if (!a || a.kind !== "note" || a.trashed || (a.role === "viewer") !== c.readOnly) c.close({ code: 4003, reason: "access changed" } as CloseEvent);
          }
        }
      } while (again);
    })().finally(() => { checking = null; });
  };

  // Browsers send cookies on any WebSocket and cannot add the CSRF header, so the Origin must be ours.
  const origin = new URL(o.config.PUBLIC_URL).origin;
  const sameOrigin = async (req: FastifyRequest) => {
    const from = req.headers.origin;
    if (from ? from !== origin : !req.headers.authorization) throw new ApiError(403, "origin");
  };

  app.get("/notes/ws", { websocket: true, preValidation: [o.authenticate, sameOrigin] }, (socket, req) => {
    const connection = collab.handleConnection(socket, new Request(origin), { userId: req.auth.userId });
    const end = () => socket.close(4001, "session ended");
    const detach = o.notifier.attach(req.auth.deviceId, end); // logout, revoke, block
    const expiry = setTimeout(end, Math.max(0, req.auth.exp * 1000 - Date.now()));
    const heartbeat = setInterval(() => socket.ping(), 25_000);
    socket.on("pong", () => connection.touch());
    socket.on("message", (data) => connection.handleMessage(data as Buffer));
    socket.on("close", (code, reason) => {
      detach(); clearTimeout(expiry); clearInterval(heartbeat);
      connection.handleClose({ code, reason: reason.toString() } as CloseEvent);
    });
  });
}
