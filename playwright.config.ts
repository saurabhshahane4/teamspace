import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:3000";
const ci = Boolean(process.env.CI);

// End-to-end and accessibility tests (`pnpm test:e2e`). CI runs `pnpm build` first and tests the
// production server; pull requests run only tests tagged @smoke (`--grep @smoke`).
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: [[ci ? "github" : "list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: ci ? "pnpm start" : "pnpm dev",
    url: baseURL,
    reuseExistingServer: !ci,
    timeout: 120_000,
  },
});
