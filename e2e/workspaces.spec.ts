import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD } from "./support/auth";
import { ACME, addWorkspace, createUser, unique } from "./support/users";

// Slice 4 · SCR-03 Create workspace, the admin's SCR-02 empty state and landing on the last
// workspace (docs/plans/slice-4.md §3 PR 5). Every test makes its own user (plan §5 risk).

async function signInAs(page: Page, email: string, password = SEED_PASSWORD) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function signOut(page: Page) {
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/auth/sign-out", { headers: { origin } });
  expect(response.ok()).toBe(true);
}

test.describe("workspaces @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test(`AC-04 · a user with no workspace signs in and sees "You're not in a workspace yet"`, async ({
    page,
  }) => {
    const user = createUser("Loner");
    await signInAs(page, user.email);

    await expect(page).toHaveURL(/\/workspaces\/new$/);
    await expect(
      page.getByRole("heading", { name: "You're not in a workspace yet" }),
    ).toBeVisible();
    const create = page.getByRole("button", { name: "Create" });
    await expect(create).toBeDisabled();
    await page.getByLabel("Workspace name").fill("   ");
    await expect(create).toBeDisabled();

    // `/` sends a user with no workspace to the same page (task 5.4).
    await page.goto("/");
    await expect(page).toHaveURL(/\/workspaces\/new$/);
  });

  test('AC-39 · creating "Northwind" lands in its empty state as admin, with "Invite people"', async ({
    page,
  }) => {
    const user = createUser("Founder");
    await signInAs(page, user.email);
    await expect(page).toHaveURL(/\/workspaces\/new$/);

    const name = unique("Northwind ");
    await page.getByLabel("Workspace name").fill(name);
    await page.getByRole("button", { name: "Create" }).click();

    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: "You're not in any channels yet" }),
    ).toBeVisible();
    await expect(main.getByRole("link", { name: "Invite people" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Browse channels" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Create a channel" })).toBeVisible();
  });

  test("AC-04 · a failed create keeps the name and offers Try again", async ({ page }) => {
    const user = createUser("Retry");
    await signInAs(page, user.email);
    await expect(page).toHaveURL(/\/workspaces\/new$/);

    let calls = 0;
    await page.route("**/api/workspaces", async (route) => {
      calls += 1;
      if (calls === 1) await route.abort("failed");
      else await route.continue();
    });
    const name = unique("Retry ");
    await page.getByLabel("Workspace name").fill(name);
    await page.getByRole("button", { name: "Create" }).click();

    await expect(page.getByRole("main").locator("form").getByRole("alert")).toContainText(
      "Couldn't create the workspace",
    );
    await expect(page.getByLabel("Workspace name")).toHaveValue(name);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  });

  test("AC-03 · after using a second workspace, signing in again lands there", async ({ page }) => {
    const user = createUser("Traveller", ACME);
    const second = addWorkspace(user, unique("Globex "));

    await signInAs(page, user.email);
    await expect(page).toHaveURL(new RegExp(`/w/${ACME}$`));

    // Opening the second workspace by URL makes it the last one used (task 5.5, Q-S4-2).
    const opened = page.waitForResponse((r) => r.url().endsWith(`/api/workspaces/${second}/open`));
    await page.goto(`/w/${second}`);
    expect((await opened).status()).toBe(204);
    await expect(
      page.getByRole("main").getByRole("heading", { name: "You're not in any channels yet" }),
    ).toBeVisible();

    await signOut(page);
    await signInAs(page, user.email);
    await expect(page).toHaveURL(new RegExp(`/w/${second}$`));
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-03 default and error (${width} px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const user = createUser("Axe");
      await signInAs(page, user.email);
      await expect(page).toHaveURL(/\/workspaces\/new$/);
      await expectNoSeriousA11yViolations(page);

      await page.route("**/api/workspaces", (route) => route.abort("failed"));
      await page.getByLabel("Workspace name").fill("Initech");
      await page.getByRole("button", { name: "Create" }).click();
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }
});
