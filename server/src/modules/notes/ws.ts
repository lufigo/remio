import { Hocuspocus } from "@hocuspocus/server";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { noteDocs, noteNodes, noteRefs, noteTaskLinks } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Notifier } from "../sync/notifier.js";
import { noteAccess } from "./access.js";
import { snapshotIfDue } from "./history.js";
import { cleanProps, defsFor } from "./props.js";
import { plainText, refsOf } from "./text.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// shortcut: no cap on the size of a note's state, a client can grow one without bound; add a limit when notes get shared widely
/** Lets the tree and sharing routes ask the WebSocket side to re-check who may still be connected (set by noteSocketRoutes). */
export type LiveAccess = {
  revalidate: () => void;
  /** Replaces the live document of a note with an older state; resolves with the state it had before, for a snapshot. */
  restore: (noteId: string, state: Buffer) => Promise<Buffer>;
  /** Changes a note's live document in place (open editors follow); the store writes it out as for any edit. */
  edit: (noteId: string, fn: (doc: Y.Doc) => void) => Promise<void>;
};
export const liveAccess = (): LiveAccess => ({ revalidate: () => {}, restore: async () => { throw new Error("not ready"); }, edit: async () => { throw new Error("not ready"); } });

export function noteSocketRoutes(app: FastifyInstance, o: { db: Db; config: Config; notifier: Notifier; authenticate: any; live: LiveAccess }) {
  const { db } = o;
  /** The collection of a note, whoever asks (the store is not on behalf of a user). */
  const noteAccessAnyone = async (id: string) => (await db.select({ c: noteNodes.collectionId }).from(noteNodes).where(eq(noteNodes.id, id)))[0]?.c;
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
    // Who adds a task reference is known only here, per update and its connection (onChange runs later, when other updates may
    // already be in). A reference new to the document is recorded with the user who sent it; the tasks route trusts only those.
    async afterLoadDocument({ document }) {
      const known = new Set(refsOf(document).tasks);
      document.on("update", (update: Uint8Array, origin: unknown) => {
        if (!Buffer.from(update.buffer, update.byteOffset, update.byteLength).includes("taskId")) return; // no task reference touched
        const now = refsOf(document).tasks, added = now.filter((t) => !known.has(t));
        for (const t of now) known.add(t);
        const from = origin as { source?: string; connection?: { context?: { userId?: string } } } | null;
        const userId = from?.source === "connection" ? from.connection?.context?.userId : undefined;
        if (!added.length || !userId) return;
        db.insert(noteTaskLinks).values(added.map((taskId) => ({ noteId: document.name, taskId, addedBy: userId }))).onConflictDoNothing()
          .catch(() => {}); // the note was purged meanwhile
      });
    },
    async onStoreDocument({ document, documentName }) {
      const state = Buffer.from(Y.encodeStateAsUpdate(document));
      const text = plainText(document);
      try {
        const a = await noteAccessAnyone(documentName);
        const defs = a ? await defsFor(db, a) : [];
        const props = cleanProps(defs, document.getMap("props").toJSON());
        const refs = refsOf(document);
        await snapshotIfDue(db, documentName, state, text);
        const fresh = await db.transaction(async (tx) => {
          await tx.insert(noteDocs).values({ noteId: documentName, state, text, props })
            .onConflictDoUpdate({ target: noteDocs.noteId, set: { state, text, props, updatedAt: new Date() } });
          const before = new Set((await tx.select({ t: noteRefs.target }).from(noteRefs).where(and(eq(noteRefs.fromNote, documentName), eq(noteRefs.kind, "user")))).map((r) => r.t));
          await tx.delete(noteRefs).where(eq(noteRefs.fromNote, documentName));
          const rows = [...refs.notes.map((target) => ({ fromNote: documentName, kind: "note" as const, target })), ...refs.users.map((target) => ({ fromNote: documentName, kind: "user" as const, target })), ...refs.tasks.map((target) => ({ fromNote: documentName, kind: "task" as const, target }))];
          if (rows.length) await tx.insert(noteRefs).values(rows);
          return refs.users.filter((u) => !before.has(u));
        });
        if (fresh.length) o.notifier.notesChanged(fresh); // the mentioned people see it in their list at once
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

  o.live.edit = async (noteId, fn) => {
    const conn = await collab.openDirectConnection(noteId, { userId: "" });
    try { await conn.transact(fn); } finally { await conn.disconnect(); }
  };

  o.live.restore = async (noteId, state) => {
    const conn = await collab.openDirectConnection(noteId, { userId: "" });
    let before = Buffer.alloc(0);
    try {
      await conn.transact((doc) => {
        before = Buffer.from(Y.encodeStateAsUpdate(doc));
        const old = new Y.Doc();
        Y.applyUpdate(old, state);
        const frag = doc.getXmlFragment("default");
        frag.delete(0, frag.length);
        frag.insert(0, old.getXmlFragment("default").toArray().map((n) => (n as Y.XmlElement | Y.XmlText).clone()));
        const props = doc.getMap("props");
        for (const k of [...props.keys()]) props.delete(k);
        for (const [k, v] of old.getMap("props").entries()) props.set(k, v);
      });
    } finally { await conn.disconnect(); }
    return before;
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
