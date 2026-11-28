import { defineConfig } from "vitest/config";

// DB-backed test files share one database, so run files one after another.
export default defineConfig({ test: { fileParallelism: false } });
