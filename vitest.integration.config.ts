import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests (`pnpm test:integration`): /api route handlers against local Supabase
// (`supabase start`). They live in tests/integration/; the first ones arrive in Slice 0 PR 3.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    // The tests share one local database: run files one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    passWithNoTests: true,
  },
});
