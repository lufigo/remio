// Reads the update written by tests/dump.rs with real Yjs and prints the resulting XML.
// Run from the repo root after: DUMP_OUT=/tmp/rust.hex cargo test --test dump
import * as Y from "yjs";
import { readFileSync } from "node:fs";
const d = new Y.Doc();
Y.applyUpdate(d, Buffer.from(readFileSync(process.env.DUMP_OUT, "utf8").trim(), "hex"));
console.log(d.getXmlFragment("default").toString());
