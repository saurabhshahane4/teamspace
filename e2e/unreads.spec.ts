import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";
import { openSidebar } from "./support/mobile";

// Slice 6 PR 4 · unreads and the "New messages" line (docs/plans/slice-6.md §3 PR 4; AC-26,
// AC-27). Seed memberships start at last_read_seq 0 and other workers' pages can mark shared
// channels read, so every test makes a private channel of its own and asserts on it only.

const WORKSPACE = "b0000000-0000-4000-8000-000000000001";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const PRIYA = "a0000000-0000-4000-8000-000000000002";
const channelPath = (id: string) => `/w/${WORKSPACE}/c/${id}`;
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** A signed-in API call from the page's context, with the Origin the API requires. */
async function api(page: Page, path: string, data: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.post(path, { data, headers: { origin } });
}

/** Posts through the API, honouring the rate limit (api.md §5). Returns the message's seq. */
async function postMessage(page: Page, channelId: string, body: string) {
  for (;;) {
    const response = await api(page, `/api/channels/${channelId}/messages`, {
      body,
      clientMsgId: crypto.randomUUID(),
    });
    if (response.status() !== 429) {
      expect(response.status()).toBe(201);
      return ((await response.json()) as { seq: number }).seq;
    }
    const { error } = await response.json();
    await page.waitForTimeout((error.retryAfter ?? 1) * 1000);
  }
}

/** A private channel of the test's own, created by `page`'s user, with Priya added. */
async function channelWithPriya(page: Page) {
  const name = `u-${crypto.randomUUID().slice(0, 8)}`;
  const created = await api(page, `/api/workspaces/${WORKSPACE}/channels`, {
    name,
    visibility: "private",
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const added = await api(page, `/api/channels/${id}/members`, { userId: PRIYA });
  expect(added.ok()).toBe(true);
  return { id, name };
}

async function signedIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  return { context, page };
}

/** A second tab in the same browser context (shares the session and BroadcastChannel). */
async function secondTab(context: BrowserContext, path: string) {
  const page = await context.newPage();
  await page.goto(path);
  await waitForLive(page);
  return page;
}

const sidebarLink = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Channels" })
    .first()
    .getByRole("link", { name: new RegExp(name) });
const unreadBadge = (page: Page, name: string) =>
  sidebarLink(page, name).locator("[data-unread-badge]");
const list = (page: Page) => page.getByRole("region", { name: /^Messages in #/ });
const row = (page: Page, text: string) =>
  list(page).locator("[data-message-id]", { hasText: text });
const divider = (page: Page) => list(page).locator("[data-new-messages]");

async function expectUnread(page: Page, name: string, count: string) {
  await expect(sidebarLink(page, name)).toHaveAttribute("data-unread", "true");
  await expect(unreadBadge(page, name)).toHaveText(new RegExp(`^${count}\\b`));
  const weight = await sidebarLink(page, name)
    .locator("[data-channel-name]")
    .evaluate((el) => Number(getComputedStyle(el).fontWeight));
  expect(weight).toBeGreaterThanOrEqual(600);
}

async function expectRead(page: Page, name: string) {
  await expect(sidebarLink(page, name)).not.toHaveAttribute("data-unread", "true");
  await expect(unreadBadge(page, name)).toHaveCount(0);
}

test.describe("unreads @smoke", () => {
  test("AC-26 · Vikram posts in a channel Priya isn't viewing; it turns bold with a count of 1, then 2", async ({
    browser,
  }) => {
    const { page: vikram } = await signedIn(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);
    const { page: priya } = await signedIn(browser, "priya@acme.test");
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);
    await expectRead(priya, name);

    await postMessage(vikram, id, `AC-26 one ${stamp()}`);
    await expectUnread(priya, name, "1");

    await postMessage(vikram, id, `AC-26 two ${stamp()}`);
    await expectUnread(priya, name, "2");
  });

  test("AC-26 · Priya's own message doesn't make the channel bold", async ({ browser }) => {
    const { page: vikram } = await signedIn(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);
    const { page: priya } = await signedIn(browser, "priya@acme.test");
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);

    await postMessage(priya, id, `AC-26 mine ${stamp()}`);
    // Vikram's message after hers proves the sidebar is listening: it counts 1, not 2.
    await postMessage(vikram, id, `AC-26 theirs ${stamp()}`);
    await expectUnread(priya, name, "1");
  });

  test('AC-27 · opening a channel with unreads lands at the "New messages" line above the first unread', async ({
    browser,
  }) => {
    test.setTimeout(120_000); // 36 posts at 10 per 10 s (api.md §5)
    const { page: vikram } = await signedIn(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);
    const { page: priya } = await signedIn(browser, "priya@acme.test");
    const tag = stamp();
    let readSeq = 0;
    for (let i = 1; i <= 6; i++) readSeq = await postMessage(vikram, id, `seen ${i} ${tag}`);
    expect((await api(priya, `/api/channels/${id}/read`, { seq: readSeq })).status()).toBe(204);
    for (let i = 1; i <= 30; i++) await postMessage(vikram, id, `unread ${i} ${tag}`);

    await priya.goto(channelPath(id));
    await waitForLive(priya);

    await expect(divider(priya)).toHaveText(/New messages/);
    await expect(divider(priya)).toBeInViewport();
    await expect(row(priya, `unread 1 ${tag}`)).toHaveAttribute("data-first-unread", "true");
    await expect(row(priya, `unread 1 ${tag}`)).toBeInViewport();
    await expect(row(priya, `seen 6 ${tag}`)).not.toHaveAttribute("data-first-unread", "true");
    // The newest isn't in view yet, so nothing is marked read (hld §4.6, Q-S6-7).
    await expect(row(priya, `unread 30 ${tag}`)).not.toBeInViewport();
    await expectUnread(priya, name, "30");

    // Only 25 load after the line (api.md §4); scrolling down loads the rest, and reaching the
    // newest marks the channel read.
    await expect(async () => {
      await list(priya).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await expect(row(priya, `unread 30 ${tag}`)).toBeInViewport({ timeout: 1000 });
    }).toPass();
    await expectRead(priya, name);
  });

  test("AC-27 · opening the channel clears the bold and the count, and the line stays for the visit", async ({
    browser,
  }) => {
    const { page: vikram } = await signedIn(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);
    const { page: priya } = await signedIn(browser, "priya@acme.test");
    const tag = stamp();
    await postMessage(vikram, id, `first ${tag}`);
    await postMessage(vikram, id, `second ${tag}`);
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);
    await expectUnread(priya, name, "2");

    await sidebarLink(priya, name).click();
    await expect(priya).toHaveURL(channelPath(id));
    await waitForLive(priya);

    await expectRead(priya, name);
    await expect(row(priya, `first ${tag}`)).toHaveAttribute("data-first-unread", "true");
    // A live message while she reads: no count, and the line stays where the visit started.
    await postMessage(vikram, id, `third ${tag}`);
    await expect(row(priya, `third ${tag}`)).toBeVisible();
    await expectRead(priya, name);
    await expect(divider(priya)).toHaveCount(1);
    await expect(row(priya, `first ${tag}`)).toHaveAttribute("data-first-unread", "true");
  });

  test("AC-27 · reading in one tab clears the count in a second tab and in a second browser", async ({
    browser,
  }) => {
    const { page: vikram } = await signedIn(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);
    const { context, page: tabA } = await signedIn(browser, "priya@acme.test");
    await tabA.goto(channelPath(GENERAL));
    await waitForLive(tabA);
    const tabB = await secondTab(context, channelPath(GENERAL));
    const { page: otherBrowser } = await signedIn(browser, "priya@acme.test");
    await otherBrowser.goto(channelPath(GENERAL));
    await waitForLive(otherBrowser);

    await postMessage(vikram, id, `cross-tab ${stamp()}`);
    for (const page of [tabA, tabB, otherBrowser]) await expectUnread(page, name, "1");

    await tabA.bringToFront();
    await sidebarLink(tabA, name).click();
    await expect(tabA).toHaveURL(channelPath(id));
    await expectRead(tabA, name);

    await expectRead(tabB, name);
    await expectRead(otherBrowser, name);
  });

  for (const width of [360, 1280]) {
    test(`NFR-06 · axe on the sidebar with an unread channel and SCR-04 with the divider at ${width} px`, async ({
      browser,
    }) => {
      const { page: vikram } = await signedIn(browser, "vikram@acme.test");
      const { id, name } = await channelWithPriya(vikram);
      const { page: priya } = await signedIn(browser, "priya@acme.test");
      await priya.setViewportSize({ width, height: 800 });
      await postMessage(vikram, id, `axe ${stamp()}`);

      await priya.goto(channelPath(GENERAL));
      await waitForLive(priya);
      // AC-103: below `desktop` the sidebar is in the drawer.
      await openSidebar(priya);
      await expect(
        priya.locator('[data-unread="true"]', { hasText: name }).filter({ visible: true }),
      ).toHaveCount(1);
      await expectNoSeriousA11yViolations(priya);

      await priya.goto(channelPath(id));
      await waitForLive(priya);
      await expect(divider(priya)).toBeVisible();
      await expectNoSeriousA11yViolations(priya);
    });
  }
});
