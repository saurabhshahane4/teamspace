import { expect, test } from "@playwright/test";
import { VIEWPORT_WIDTHS, expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";

// Slice 0 walking skeleton (docs/plans/slice-0.md §PR 5, task 5.2), against local Supabase.
test.describe("walking skeleton @smoke", () => {
  test("AC-16 · a message posted by Priya appears for Vikram without reload", async ({
    browser,
  }) => {
    const priya = await (await browser.newContext()).newPage();
    const vikram = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    await signIn(vikram, "vikram@acme.test");
    await expect(vikram.getByRole("heading", { name: "#general" })).toBeVisible();
    await waitForLive(vikram);
    let reloaded = false;
    vikram.on("framenavigated", (frame) => {
      if (frame === vikram.mainFrame()) reloaded = true;
    });

    const text = `Walking skeleton ${Date.now()}`;
    await priya.getByLabel("Message #general").fill(text);
    await priya.getByLabel("Message #general").press("Enter");

    // AC-13 on the sender's side: optimistic, then confirmed with author and time.
    await expect(priya.getByText(text)).toBeVisible();
    // AC-16: live on the other side, within NFR-01's budget, with no navigation.
    await expect(vikram.getByText(text)).toBeVisible({ timeout: 5_000 });
    const row = vikram.locator("li", { hasText: text });
    await expect(row.getByText("Priya")).toBeVisible();
    await expect(row.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
    expect(reloaded).toBe(false);
  });

  test("AC-01 · signs in with email and password and lands on #general", async ({ page }) => {
    await signIn(page, "priya@acme.test");
    await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();
  });

  test("AC-02 · wrong password shows one message that doesn't say which field", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill("priya@acme.test");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    // Scoped to the form: Next.js adds its own role="alert" route announcer to every page.
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Email or password is incorrect",
    );
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  for (const width of VIEWPORT_WIDTHS.filter((w) => w !== 768)) {
    test(`a11y · sign-in has no serious or critical axe violations (${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/sign-in");
      await expectNoSeriousA11yViolations(page);
    });

    test(`a11y · channel page has no serious or critical axe violations (${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await signIn(page, "vikram@acme.test");
      await waitForLive(page);
      await expectNoSeriousA11yViolations(page);
    });
  }
});
