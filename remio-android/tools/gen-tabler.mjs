// Generates app/src/main/assets/tabler.tsv from the @tabler/icons package (MIT, https://tabler.io/icons), outline style.
// Usage: node tools/gen-tabler.mjs <path to the unpacked package> (npm pack @tabler/icons@3 and unpack it somewhere outside the repo).
// One line per icon: name <TAB> comma separated search tags <TAB> SVG path data of its strokes joined by "|".
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) { console.error("usage: node tools/gen-tabler.mjs <package dir>"); process.exit(1); }
const nodes = JSON.parse(readFileSync(join(dir, "tabler-nodes-outline.json"), "utf8"));
const meta = JSON.parse(readFileSync(join(dir, "icons.json"), "utf8"));
const lines = [];
for (const name of Object.keys(nodes).sort()) {
  const paths = nodes[name].filter(([t, a]) => t === "path" && a.d && a.stroke !== "none").map(([, a]) => a.d.replace(/\s+/g, " ").trim());
  if (!paths.length) continue;
  const tags = [...new Set([name.replace(/-/g, " "), ...(meta[name]?.tags ?? []).map(String)])].map((t) => t.replace(/[\t,|]/g, " ")).join(",");
  lines.push(`${name}\t${tags}\t${paths.join("|")}`);
}
writeFileSync(new URL("../app/src/main/assets/tabler.tsv", import.meta.url), lines.join("\n") + "\n");
console.log(`${lines.length} icons`);
