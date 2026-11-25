import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";

// Slice 1 · private channel integrity (docs/plans/slice-1.md §3 PR 4, docs/trd.md §5.4).
// These tests change #finance membership, so they run in order and reset it before each test.

const WORKSPACE = "b0000000-0000-4000-8000-000000000001";
const FINANCE = "c0000000-0000-4000-8000-000000000002";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";
const PRIYA = "a0000000-0000-4000-8000-000000000002";
const channelPath = (id: string) => `/w/${WORKSPACE}/c/${id}`;

/** A signed-in API call from the page's context (cookies), with the Origin the API requires. */
async function api(page: Page, path: string, data?: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.post(path, { data: data ?? {}, headers: { origin } });
}

/** Puts #finance back to its seed membership: Vikram only. */
async function resetFinance(browser: import("@playwright/test").Browser) {
  for (const email of ["priya@acme.test", "arjun@acme.test"]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, email);
    const response = await api(page, `/api/channels/${FINANCE}/leave`);
    // 204 left; 403 not_a_member when already out of it.
    expect([204, 403]).toContain(response.status());
    await context.close();
  }
}

test.describe.configure({ mode: "serial" });

test.describe("private channel integrity @smoke", () => {
  test.beforeEach(async ({ browser }) => {
    await resetFinance(browser);
  });

  test("AC-14 c1 · Priya opens the #finance link: composer disabled with the reason, no messages in the DOM", async ({
    browser,
  }) => {
    const vikram = await (await browser.newContext()).newPage();
    await signIn(vikram, "vikram@acme.test");
    const secret = `Q3 numbers ${Date.now()}`;
    const posted = await api(vikram, `/api/channels/${FINANCE}/messages`, {
      body: secret,
      clientMsgId: crypto.randomUUID(),
    });
    expect(posted.status()).toBe(201);

    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    await priya.goto(channelPath(FINANCE));

    await expect(priya.getByRole("heading", { name: "#finance" })).toBeVisible();
    await expect(priya.getByRole("img", { name: "Private channel" })).toBeVisible();
    await expect(priya.getByText("You're not a member of #finance")).toBeVisible();
    await expect(priya.getByRole("textbox", { name: "Message #finance" })).toHaveCount(0);
    await expect(priya.getByRole("button", { name: "Join channel" })).toHaveCount(0);
    expect(await priya.content()).not.toContain(secret);
  });

  test("AC-14 c4 · Meera posts in #project-x and Priya sees it", async ({ browser }) => {
    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    await priya.goto(channelPath(PROJECT_X));
    await waitForLive(priya);

    const meera = await (await browser.newContext()).newPage();
    await signIn(meera, "meera@acme.test");
    await expect(meera.getByRole("heading", { name: "#project-x" })).toBeVisible();
    const text = `Guest update ${Date.now()}`;
    await meera.getByLabel("Message #project-x").fill(text);
    await meera.getByLabel("Message #project-x").press("Enter");

    await expect(meera.locator("li", { hasText: text }).getByText("Not sent")).toHaveCount(0);
    await expect(priya.getByText(text)).toBeVisible({ timeout: 5_000 });
  });

  test("AC-14 c5 · Priya on #finance; Vikram adds her → messages load and the composer enables without reload", async ({
    browser,
  }) => {
    const vikram = await (await browser.newContext()).newPage();
    await signIn(vikram, "vikram@acme.test");
    const text = `Budget review ${Date.now()}`;
    const posted = await api(vikram, `/api/channels/${FINANCE}/messages`, {
      body: text,
      clientMsgId: crypto.randomUUID(),
    });
    expect(posted.status()).toBe(201);

    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    await priya.goto(channelPath(FINANCE));
    await expect(priya.getByText("You're not a member of #finance")).toBeVisible();
    await expect(priya.locator('[data-user-realtime="joined"]')).toBeVisible();
    // A reload replaces the document and loses this marker. (Playwright's framenavigated also
    // fires for same-document history updates, such as the router refresh of the sidebar.)
    await priya.evaluate(() => {
      (window as unknown as Record<string, unknown>).__sameDocument = true;
    });

    // "Add people" is Slice 3: Vikram adds her through the API from his signed-in context.
    const added = await api(vikram, `/api/channels/${FINANCE}/members`, { userId: PRIYA });
    expect(added.status()).toBe(201);

    await expect(priya.getByText(text)).toBeVisible({ timeout: 5_000 });
    const composer = priya.getByRole("textbox", { name: "Message #finance" });
    await expect(composer).toBeEnabled();
    await expect(priya.getByText("You're not a member of #finance")).toHaveCount(0);
    expect(
      await priya.evaluate(() => (window as unknown as Record<string, unknown>).__sameDocument),
    ).toBe(true);

    const reply = `Thanks Vikram ${Date.now()}`;
    await composer.fill(reply);
    await composer.press("Enter");
    await expect(priya.locator("li", { hasText: reply })).toBeVisible();
    await expect(priya.locator("li", { hasText: reply }).getByText("Not sent")).toHaveCount(0);
  });

  test('AC-14 c6 · Arjun opens #finance, sees "Join channel" and no messages; joins and posts', async ({
    browser,
  }) => {
    const vikram = await (await browser.newContext()).newPage();
    await signIn(vikram, "vikram@acme.test");
    const secret = `Payroll ${Date.now()}`;
    const posted = await api(vikram, `/api/channels/${FINANCE}/messages`, {
      body: secret,
      clientMsgId: crypto.randomUUID(),
    });
    expect(posted.status()).toBe(201);

    const arjun = await (await browser.newContext()).newPage();
    await signIn(arjun, "arjun@acme.test");
    await arjun.goto(channelPath(FINANCE));
    await expect(arjun.getByRole("heading", { name: "#finance" })).toBeVisible();
    const join = arjun.getByRole("button", { name: "Join channel" });
    await expect(join).toBeVisible();
    await expect(arjun.getByText(/joining is logged/i)).toBeVisible();
    expect(await arjun.content()).not.toContain(secret);

    await join.click();
    await expect(arjun.getByText(secret)).toBeVisible({ timeout: 5_000 });
    const composer = arjun.getByRole("textbox", { name: "Message #finance" });
    await expect(composer).toBeEnabled();
    const text = `Admin here ${Date.now()}`;
    await composer.fill(text);
    await composer.press("Enter");
    await expect(arjun.locator("li", { hasText: text })).toBeVisible();
    await expect(arjun.locator("li", { hasText: text }).getByText("Not sent")).toHaveCount(0);
  });

  test("AC-07 · Meera opening the #finance link gets the not-found state", async ({ page }) => {
    await signIn(page, "meera@acme.test");
    await page.goto(channelPath(FINANCE));
    await expect(page.getByText("This channel doesn't exist or you can't see it")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to workspace home" })).toBeVisible();
    await expect(page.getByText("finance")).toHaveCount(0);
  });

  test("AC-12 · Priya's sidebar lists #general and #project-x and not #finance", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    const sidebar = page.getByRole("navigation", { name: "Channels" });
    await expect(sidebar.getByRole("link", { name: "general" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: /project-x/ })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: /finance/ })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "general" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  for (const width of [360, 1280]) {
    test(`a11y · non-member, admin-not-joined and not-found states have no serious axe violations (${width} px)`, async ({
      browser,
    }) => {
      for (const [email, expected] of [
        ["priya@acme.test", "You're not a member of #finance"],
        ["arjun@acme.test", "Join channel"],
        ["meera@acme.test", "This channel doesn't exist or you can't see it"],
      ] as const) {
        const context = await browser.newContext({ viewport: { width, height: 800 } });
        const page = await context.newPage();
        await signIn(page, email);
        await page.goto(channelPath(FINANCE));
        await expect(page.getByText(expected).first()).toBeVisible();
        await expectNoSeriousA11yViolations(page);
        await context.close();
      }
    });
  }
});
