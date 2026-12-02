import { expect, type Page } from "@playwright/test";

export const SEED_PASSWORD = "teamspace-local-only";

/**
 * How long set-up steps (signing in, joining the channel's Realtime topic) may take. They aren't
 * the behaviour under test. On a loaded CI runner the sign-in request itself is fast (traces show
 * under 100 ms, rarely 1 to 6 s), but the server render of the landing channel after it passed
 * 15 s, and a Realtime join passed 5 s (CI runs on #77 and main, 2026-12-02).
 */
export const SETUP_TIMEOUT = 30_000;

/** Signs in through SCR-01 and waits for the landing channel (set-up: SETUP_TIMEOUT). */
export async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+\/c\/[0-9a-f-]+$/, { timeout: SETUP_TIMEOUT });
}

/** Waits until the open channel's private Realtime topic is joined. */
export async function waitForLive(page: Page) {
  await expect(page.locator('[data-realtime="joined"]')).toBeVisible({ timeout: SETUP_TIMEOUT });
}
