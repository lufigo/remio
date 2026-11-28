import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [svelte()],
  build: { outDir: "dist", target: "es2022" },
  server: { proxy: { "/api": "http://localhost:3000" } }, // `vite dev` against a running server
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
