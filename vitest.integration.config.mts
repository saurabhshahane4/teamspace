import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests (`pnpm test:integration`): /api route handlers against local Supabase
// (`supabase start`). They live in tests/integration/ and call the handlers with a Request.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/support/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    setupFiles: ["tests/integration/support/env.ts"],
    // The tests share one local database: run files one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    passWithNoTests: true,
  },
});
