import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:3000";
const ci = Boolean(process.env.CI);

// End-to-end and accessibility tests (`pnpm test:e2e`). CI runs `pnpm build` first and tests the
// production server. On pull requests CI sets E2E_SMOKE=1: the desktop `chromium` project then runs
// only tests tagged @smoke, while the `mobile` and `tablet` projects (about 20 tests) run in full,
// so their non-smoke tests can't first fail on a release branch (Slice 21, CI run 47077943891).
const smokeOnly = Boolean(process.env.E2E_SMOKE);
export default defineConfig({
  testDir: "e2e",
  // Seed users share the posting rate limit (10 per 10 s, docs/api.md §5) across parallel tests,
  // so a test that posts several messages may sleep out a window. Assertions keep their own 5 s.
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: [[ci ? "github" : "list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    // AC-101 (docs/plans/slice-20.md Q-S20-9): tests run with reduced motion, so axe never scans a
    // half-faded dialog and clicks never wait on an animation. The motion test turns it back on.
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      ...(smokeOnly ? { grep: /@smoke/ } : {}),
    },
    // Slice 21 (ADR-0028): a phone and a tablet with touch, each running only its own spec, so
    // the desktop suite doesn't run three times. Chromium for both (CI installs only Chromium; the
    // iPad's WebKit is covered by the manual device check, docs/plans/slice-21.md §8).
    {
      name: "mobile",
      testMatch: /mobile\.spec\.ts$/,
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "tablet",
      testMatch: /tablet\.spec\.ts$/,
      use: { ...devices["iPad Mini"], browserName: "chromium" },
    },
  ],
  webServer: {
    command: ci ? "pnpm start" : "pnpm dev",
    url: baseURL,
    reuseExistingServer: !ci,
    timeout: 120_000,
  },
});
