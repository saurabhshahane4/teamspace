import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests (`pnpm test`): no network, no database. Integration tests are in tests/integration/
// and run with vitest.integration.config.mts against local Supabase.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/support/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
    environment: "node",
  },
});
