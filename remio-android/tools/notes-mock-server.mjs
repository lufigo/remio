// tools/mock-server.mjs plus the notes endpoints for emulator tests of the editor: GET /api/v1/notes/tree, a real Hocuspocus 4 WebSocket on /api/v1/notes/ws
// (seeded from yrs-bridge/tests/vector1.json) and GET /__edit?text=... which inserts text into the second block as another client would.
// From the repo root: docker run -d --name remio-mock -p 127.0.0.1:8099:8099 -v "$PWD":/app -w /app/server node:22-alpine sh -c 'node --input-type=module < /app/remio-android/tools/notes-mock-server.mjs'
// then adb reverse tcp:8099 tcp:8099. Like the mock it needs the temporary debug hooks (cleartext, a session without PocketID) that are not in the repo.
import http from "node:http";
import { Hocuspocus } from "@hocuspocus/server";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import { readFileSync } from "node:fs";

let captured;
const create = http.createServer.bind(http);
http.createServer = (...a) => (captured = create(...a));
await import("/app/remio-android/tools/mock-server.mjs");
const orig = captured.listeners("request")[0];
captured.removeAllListeners("request");
const NOTE = "01890000-0000-7000-8000-0000000000aa";
captured.on("request", (req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p === "/api/v1/notes/tree") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ collections: [{ id: "c1", name: "Test", role: "owner" }], nodes: [{ id: NOTE, collection_id: "c1", parent_id: null, kind: "note", title: "Prototyp", position: "a0" }], shared: [], embeds: false }));
  }
  if (p === "/__edit") {
    const text = new URL(req.url, "http://x").searchParams.get("text") ?? "REMOTE ";
    hp.openDirectConnection(NOTE, {}).then(async (conn) => {
      await conn.transact((d) => { d.getXmlFragment("default").get(1).get(0).insert(0, text); });
      await conn.disconnect();
      res.end("ok");
    });
    return;
  }
  orig(req, res);
});
const seed = Buffer.from(JSON.parse(readFileSync("/app/remio-android/yrs-bridge/tests/vector1.json", "utf8")).update, "hex");
const hp = new Hocuspocus({ quiet: true, async onLoadDocument({ document }) { Y.applyUpdate(document, seed); } });
const wss = new WebSocketServer({ noServer: true });
captured.on("upgrade", (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => {
  console.log("WS", req.url, req.headers.authorization);
  const c = hp.handleConnection(ws, new Request("http://localhost"), {});
  ws.on("message", (d) => c.handleMessage(d));
  ws.on("close", (code, reason) => c.handleClose({ code, reason: reason.toString() }));
}));
setInterval(() => { for (const d of hp.documents.values()) console.log("DOC", d.getXmlFragment("default").toString().slice(0, 400)); }, 3000);
