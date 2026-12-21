import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

type Node = [string, Record<string, string>];
/**
 * Tabler icons (outline) as virtual modules, so only what the app uses ships eagerly:
 * `virtual:tabler-ui` is the few icons named in src/lib/ui-icons.json, `virtual:tabler-all` is every icon (name, svg body, tags)
 * for the list icon picker and is imported lazily, which makes it a chunk of its own.
 */
function tabler(): Plugin {
  const dir = dirname(createRequire(import.meta.url).resolve("@tabler/icons/package.json"));
  const body = (nodes: Node[]) => nodes.map(([tag, a]) => `<${tag} ${Object.entries(a).filter(([k]) => k !== "key").map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
  const load = () => ({
    nodes: JSON.parse(readFileSync(join(dir, "tabler-nodes-outline.json"), "utf8")) as Record<string, Node[]>,
    meta: JSON.parse(readFileSync(join(dir, "icons.json"), "utf8")) as Record<string, { tags?: string[] }>,
  });
  return {
    name: "tabler",
    resolveId: (id) => (id === "virtual:tabler-ui" || id === "virtual:tabler-all" ? `\0${id}` : undefined),
    load(id) {
      if (id === "\0virtual:tabler-ui") {
        const names = JSON.parse(readFileSync(new URL("./src/lib/ui-icons.json", import.meta.url), "utf8")) as Record<string, string>;
        const { nodes } = load();
        return `export default ${JSON.stringify(Object.fromEntries(Object.entries(names).map(([k, n]) => {
          if (!nodes[n]) throw new Error(`Tabler icon "${n}" (ui-icons.json: ${k}) does not exist`);
          return [k, body(nodes[n])];
        })))}`;
      }
      if (id === "\0virtual:tabler-all") {
        const { nodes, meta } = load();
        return `export default ${JSON.stringify(Object.entries(nodes).map(([n, v]) => [n, body(v), (meta[n]?.tags ?? []).join(" ")]))}`;
      }
    },
  };
}

export default defineConfig({
  plugins: [svelte(), tabler()],
  // cal-core (D-098) from remio-core/cal-core/tools/build-wasm.sh, loaded lazily by the calendar module
  resolve: { alias: { "@cal-core/web": fileURLToPath(new URL("../remio-core/cal-core/pkg/web/cal_core.js", import.meta.url)) } },
  build: { outDir: "dist", target: "es2022", chunkSizeWarningLimit: 2000 }, // the lazy all-icons chunk is large on purpose
  server: { proxy: { "/api": "http://localhost:3000" }, fs: { allow: [".", "../remio-core/cal-core/pkg/web"] } }, // `vite dev` against a running server
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
