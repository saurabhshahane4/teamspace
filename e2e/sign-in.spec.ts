import { expect, test, type Page } from "@playwright/test";
import { THEMES, VIEWPORT_WIDTHS, expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD } from "./support/auth";
import { ACME } from "./support/users";

// Slice 22 · the sign-in screen (docs/plans/slice-22.md §5.4; AC-116, SCR-01). The frame is the
// same for sign-in, its Reset password state and the set-new-password page: a brand panel beside
// the form from 768 px, a brand band above a form sheet below it. The phone checks run in the
// `mobile` project too (mobile.spec.ts, AC-116 c4).

const brand = (page: Page) => page.getByRole("region", { name: "About teamspace" });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test.describe("sign-in frame @smoke", () => {
  for (const width of [1280, 768]) {
    test(`AC-116 c1 · from 768 px the brand panel sits beside the form (${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/sign-in");
      await expect(heading(page)).toHaveText("Sign in");
      await expect(brand(page).getByText("Where your team talks it through.")).toBeVisible();
      await expect(brand(page).getByText(/^Channels, threads and direct messages/)).toBeVisible();
      await expect(brand(page).getByText("teamspace", { exact: true })).toBeVisible();
      await expect(page.locator("[data-app-picture]")).toHaveAttribute("aria-hidden", "true");
      const panel = (await brand(page).boundingBox())!;
      const form = (await page.getByRole("form", { name: "Sign in" }).boundingBox())!;
      expect(panel.x).toBe(0);
      expect(form.x).toBeGreaterThanOrEqual(panel.x + panel.width);
      expect(Math.round(panel.height)).toBe(800);
      await expect(page.getByText(/Workspaces are invite-only/)).toBeVisible();
    });
  }

  test("AC-116 c2 · below 768 px the brand band sits above a form sheet with rounded top corners", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/sign-in");
    const band = (await brand(page).boundingBox())!;
    const sheet = page.locator("main").filter({ has: page.getByRole("form", { name: "Sign in" }) });
    const box = (await sheet.boundingBox())!;
    expect(band.width).toBe(360);
    expect(box.y).toBeGreaterThan(band.y + band.height / 2);
    await expect(sheet).not.toHaveCSS("border-top-left-radius", "0px");
    await expect(brand(page).getByText(/^Channels, threads and direct messages/)).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  });

  test("AC-116 c3 · show or hide the password; Forgot password? opens Reset password in the same frame; ?next= is kept", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/sign-in?next=${encodeURIComponent(`/w/${ACME}/saved`)}`);
    const password = page.getByLabel("Password");
    await password.fill(SEED_PASSWORD);
    const show = page.getByRole("button", { name: "Show password" });
    await expect(password).toHaveAttribute("type", "password");
    await expect(show).toHaveAttribute("aria-pressed", "false");
    await show.click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(show).toHaveAttribute("aria-pressed", "true");
    await show.click();
    await expect(password).toHaveAttribute("type", "password");

    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(heading(page)).toHaveText("Reset password");
    await expect(brand(page)).toBeVisible();
    await page.getByRole("button", { name: "Back to sign in" }).click();
    await expect(heading(page)).toHaveText("Sign in");

    await page.getByLabel("Email").fill("priya@acme.test");
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${ACME}/saved$`), { timeout: 30_000 });
  });
});

test.describe("sign-in accessibility", () => {
  for (const colorScheme of THEMES) {
    for (const width of VIEWPORT_WIDTHS) {
      test(`AC-116 c5 · sign-in and Reset password pass axe (${colorScheme}, ${width} px)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme });
        await page.goto("/sign-in");
        await expect(heading(page)).toHaveText("Sign in");
        await expectNoSeriousA11yViolations(page);
        await page.getByRole("button", { name: "Forgot password?" }).click();
        await expect(heading(page)).toHaveText("Reset password");
        await expectNoSeriousA11yViolations(page);
      });
    }
  }
});
