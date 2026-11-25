import { expect, type Page } from "@playwright/test";

export const SEED_PASSWORD = "teamspace-local-only";

/** Signs in through SCR-01 and waits for the landing channel. */
export async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+\/c\/[0-9a-f-]+$/);
}

/** Waits until the open channel's private Realtime topic is joined. */
export async function waitForLive(page: Page) {
  await expect(page.locator('[data-realtime="joined"]')).toBeVisible();
}
