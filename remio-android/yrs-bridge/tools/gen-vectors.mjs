// Builds a Yjs document shaped like the web editor (y-tiptap) and prints its update as hex.
// Run from the repo root: docker run --rm -i -v "$PWD":/app -w /app/web node:22-alpine node --input-type=module < remio-android/yrs-bridge/tools/gen-vectors.mjs
import * as Y from "yjs";

const doc = new Y.Doc();
const frag = doc.getXmlFragment("default");
const el = (tag, attrs = {}) => {
  const e = new Y.XmlElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const text = (parts) => {
  const t = new Y.XmlText();
  let i = 0;
  for (const [s, marks] of parts) {
    t.insert(i, s, marks);
    i += s.length;
  }
  return t;
};

const h = el("heading", { level: 2 });
h.insert(0, [text([["Title", {}]])]);
const p = el("paragraph");
p.insert(0, [text([["Hello ", {}], ["bold", { bold: {} }], [" and ", {}], ["link", { link: { href: "https://x.cz" } }]])]);
const task = el("taskItem", { checked: true });
const tp = el("paragraph");
tp.insert(0, [text([["Buy milk", {}]])]);
task.insert(0, [tp]);
const list = el("taskList");
list.insert(0, [task]);
const para2 = el("paragraph");
para2.insert(0, [text([["See ", {}]]), el("noteLink", { noteId: "01890000-0000-7000-8000-000000000001", title: "Other" })]);
frag.insert(0, [h, p, list, para2]);
doc.getMap("props").set("tags", ["a", "b"]);
doc.getMap("props").set("done", true);

const hex = (u) => Buffer.from(u).toString("hex");
console.log(JSON.stringify({ update: hex(Y.encodeStateAsUpdate(doc)), stateVector: hex(Y.encodeStateVector(doc)) }));
