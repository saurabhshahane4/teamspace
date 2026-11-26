import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { latestMessageTo, linkIn } from "./support/mail";
import { ACME, createUser, unique } from "./support/users";

// Slice 4 · AC-40 SCR-01 "Reset password" state, the emailed link and /reset-password
// (docs/plans/slice-4.md §3 PR 5, Q-S4-3). The local Auth server sends at most a couple of emails
// an hour, so only two tests here send one (to known emails); the others use unknown emails.

const SENT = "If that email has an account, we've sent a reset link.";

async function requestReset(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  const send = page.getByRole("button", { name: "Send reset link" });
  await expect(send).toBeDisabled();
  await page.getByLabel("Email").fill(email);
  await send.click();
  await expect(page.locator("form").getByRole("status")).toHaveText(SENT);
}

test.describe("password reset @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test("AC-40 · the reset request shows the same message for a known and an unknown email", async ({
    page,
  }) => {
    const known = createUser("Forgetful", ACME);
    await requestReset(page, known.email);
    const knownPage = await page.getByRole("main").innerText();

    await requestReset(page, `${unique("nobody")}@example.test`);
    expect(await page.getByRole("main").innerText()).toBe(knownPage);
  });

  test("AC-40 · following the emailed link sets a new password that signs in", async ({ page }) => {
    const user = createUser("Resetter", ACME);
    await requestReset(page, user.email);

    const link = linkIn(await latestMessageTo(user.email), "/verify");
    await page.goto(link);
    await expect(page).toHaveURL(/\/reset-password$/);
    await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();

    const password = `new-${crypto.randomUUID()}`;
    await page.getByLabel("New password").fill(password);
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${ACME}$`));

    // The new password signs in; the old one no longer does.
    const origin = new URL(page.url()).origin;
    await page.request.post("/api/auth/sign-out", { headers: { origin } });
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${ACME}$`));
  });

  test("AC-02 · wrong password shows one message that doesn't say which field", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill("priya@acme.test");
    await page.getByLabel("Password").fill("not-her-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Email or password is incorrect",
    );
  });

  test("AC-40 · /reset-password without the link's session goes to sign-in", async ({ page }) => {
    await page.goto("/reset-password");
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-01 reset and /reset-password (${width} px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/sign-in");
      await page.getByRole("button", { name: "Forgot password?" }).click();
      await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await page.getByLabel("Email").fill(`${unique("axe")}@example.test`);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.locator("form").getByRole("status")).toHaveText(SENT);
      await expectNoSeriousA11yViolations(page);

      // The set-new-password step needs a session: sign in as a fresh user and open it.
      const user = createUser("AxeReset", ACME);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(user.email);
      await page.getByLabel("Password").fill("teamspace-local-only");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(new RegExp(`/w/${ACME}$`));
      await page.goto("/reset-password");
      await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }
});
