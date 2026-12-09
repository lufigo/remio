// Stand-alone Hocuspocus server (same libraries and hooks style as server/src/modules/notes/ws.ts) for checking the Android
// client against the real protocol implementation. No auth. Seeded with yrs-bridge/tests/vector1.json.
// From the repo root: docker run --rm -i -p 127.0.0.1:1234:1234 -v "$PWD":/app -w /app/server node:22-alpine node --input-type=module < remio-android/tools/hocuspocus-dev-server.mjs
import { Hocuspocus } from "@hocuspocus/server";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import { readFileSync } from "node:fs";

const seed = Buffer.from(JSON.parse(readFileSync("/app/remio-android/yrs-bridge/tests/vector1.json", "utf8")).update, "hex");
const hp = new Hocuspocus({
  quiet: true,
  async onLoadDocument({ document }) { Y.applyUpdate(document, seed); },
});
const wss = new WebSocketServer({ port: 1234, host: "0.0.0.0" });
wss.on("connection", (socket, req) => {
  const c = hp.handleConnection(socket, new Request("http://localhost"), {});
  socket.on("message", (d) => c.handleMessage(d));
  socket.on("close", (code, reason) => c.handleClose({ code, reason: reason.toString() }));
});
// every 2 s print the document so a run can be inspected: the text of the first node
setInterval(() => {
  for (const d of hp.documents.values()) console.log(d.name, d.getXmlFragment("default").toString().slice(0, 300));
}, 2000);
console.log("listening on 1234");
