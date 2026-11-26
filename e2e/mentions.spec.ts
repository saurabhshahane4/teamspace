import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";

// Slice 5 PR 5 · mentions and badge (docs/plans/slice-5.md §3 PR 5). Every test posts its own
// messages with a random suffix; the badge tests use a private channel of their own, so counts
// from parallel workers can't collide (plan §5 risk).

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

/** Posts through the API, honouring the rate limit (api.md §5). */
async function postMessage(page: Page, channelId: string, body: string, parentId?: string) {
  for (;;) {
    const response = await api(page, `/api/channels/${channelId}/messages`, {
      body,
      clientMsgId: crypto.randomUUID(),
      ...(parentId ? { parentId } : {}),
    });
    if (response.status() !== 429) {
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string; mentions: string[] };
    }
    const { error } = await response.json();
    await page.waitForTimeout((error.retryAfter ?? 1) * 1000);
  }
}

/** A private channel of the test's own, with Priya added; returns its id and name. */
async function channelWithPriya(page: Page) {
  const name = `m-${crypto.randomUUID().slice(0, 8)}`;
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

async function userPage(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  return page;
}

const composer = (page: Page) => page.getByRole("textbox", { name: "Message #general" });
const menu = (page: Page) => page.getByRole("listbox", { name: "People in this channel" });
const row = (page: Page, text: string) =>
  page
    .getByRole("region", { name: /^Messages in #/ })
    .locator("[data-message-id]", { hasText: text });
const sidebarLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(name) });
const badge = (page: Page, name: string) => sidebarLink(page, name).locator("[data-mention-badge]");
const panel = (page: Page) => page.getByRole("complementary", { name: "Thread" });

test.describe("mentions @smoke", () => {
  test('AC-22 · typing "@pr" in #general offers Priya; picking her sends a mention', async ({
    browser,
  }) => {
    const vikram = await userPage(browser, "vikram@acme.test");
    await vikram.goto(channelPath(GENERAL));
    await waitForLive(vikram);

    const text = `AC-22 pick ${stamp()}`;
    await composer(vikram).fill(`${text} `);
    await composer(vikram).pressSequentially("@pr");
    const priya = menu(vikram).getByRole("option", { name: "Priya" });
    await expect(priya).toBeVisible();
    // The highlighted row is announced through the text area (handoff MentionMenu).
    await expect(priya).toHaveAttribute("aria-selected", "true");
    await expect(composer(vikram)).toHaveAttribute(
      "aria-activedescendant",
      (await priya.getAttribute("id"))!,
    );
    await composer(vikram).press("Enter");
    await expect(menu(vikram)).toHaveCount(0);
    await expect(composer(vikram)).toHaveValue(`${text} @Priya `);
    await composer(vikram).press("Enter");

    // Stored as a mention, shown as a chip (ADR-0007), not as the typed text.
    const sent = row(vikram, text);
    await expect(sent.locator('[data-mention="other"]')).toHaveText("@Priya");
    await expect(sent.getByText("Not sent")).toHaveCount(0);
    await expect(sent).not.toContainText("<@");
  });

  test('AC-21 · typing "@me" in #general offers no Meera; "No one by that name in this channel"', async ({
    browser,
  }) => {
    const vikram = await userPage(browser, "vikram@acme.test");
    await vikram.goto(channelPath(GENERAL));
    await waitForLive(vikram);

    await composer(vikram).pressSequentially("hello @me");
    await expect(vikram.getByText("No one by that name in this channel")).toBeVisible();
    await expect(vikram.getByRole("option", { name: /Meera/ })).toHaveCount(0);
    await composer(vikram).press("Escape");
    await expect(vikram.getByText("No one by that name in this channel")).toHaveCount(0);
  });

  test("AC-22 · Priya sees the message that mentions her highlighted", async ({ browser }) => {
    // Its own channel: Priya's tabs in other tests sit on #general and would see it first.
    const vikram = await userPage(browser, "vikram@acme.test");
    const { id } = await channelWithPriya(vikram);
    const text = `AC-22 highlight ${stamp()}`;
    await postMessage(vikram, id, `${text} <@${PRIYA}> please look`);

    const priya = await userPage(browser, "priya@acme.test");
    await priya.goto(channelPath(id));
    await waitForLive(priya);
    const mine = row(priya, text);
    await expect(mine).toHaveAttribute("data-mentions-you", "true");
    await expect(mine.locator('[data-mention="me"]')).toHaveText("@Priya");

    // The author's own copy isn't highlighted.
    await vikram.goto(channelPath(id));
    await waitForLive(vikram);
    await expect(row(vikram, text).locator('[data-mention="other"]')).toHaveText("@Priya");
    await expect(row(vikram, text)).not.toHaveAttribute("data-mentions-you", "true");
  });

  test("AC-23 · Priya's mention badge rises live, and opening the message clears it in every tab", async ({
    browser,
  }) => {
    const vikram = await userPage(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);

    const priyaContext = await browser.newContext();
    const tabA = await priyaContext.newPage();
    await signIn(tabA, "priya@acme.test");
    const tabB = await priyaContext.newPage();
    for (const tab of [tabA, tabB]) {
      await tab.goto(channelPath(GENERAL));
      await waitForLive(tab);
      await expect(sidebarLink(tab, name)).toBeVisible();
      await expect(badge(tab, name)).toHaveCount(0);
    }

    const text = `AC-23 badge ${stamp()}`;
    await postMessage(vikram, id, `${text} <@${PRIYA}>`);
    for (const tab of [tabA, tabB])
      await expect(badge(tab, name)).toHaveText(/^1\b/, { timeout: 5_000 });

    await sidebarLink(tabA, name).click();
    await expect(row(tabA, text)).toBeVisible();
    for (const tab of [tabA, tabB])
      await expect(badge(tab, name)).toHaveCount(0, { timeout: 5_000 });
  });

  test("AC-23 · a mention in a thread raises the badge; opening the channel opens the thread at the reply", async ({
    browser,
  }) => {
    const vikram = await userPage(browser, "vikram@acme.test");
    const { id, name } = await channelWithPriya(vikram);
    const parent = await postMessage(vikram, id, `E-06 parent ${stamp()}`);

    const priya = await userPage(browser, "priya@acme.test");
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);
    await expect(sidebarLink(priya, name)).toBeVisible();

    const reply = `E-06 reply ${stamp()}`;
    await postMessage(vikram, id, `${reply} <@${PRIYA}>`, parent.id);
    await expect(badge(priya, name)).toHaveText(/^1\b/, { timeout: 5_000 });

    await sidebarLink(priya, name).click();
    await expect(priya).toHaveURL(new RegExp(`/c/${id}\\?thread=${parent.id}$`));
    const target = panel(priya).locator("[data-message-id]", { hasText: reply });
    await expect(target).toHaveAttribute("data-mentions-you", "true");
    await expect(badge(priya, name)).toHaveCount(0, { timeout: 5_000 });
  });
});

test.describe("mentions accessibility @smoke", () => {
  for (const width of [360, 1280]) {
    test(`NFR-06 · the mention menu and a highlighted row pass axe at ${width} px`, async ({
      browser,
    }) => {
      const vikram = await userPage(browser, "vikram@acme.test");
      await vikram.setViewportSize({ width, height: 800 });
      await vikram.goto(channelPath(GENERAL));
      await waitForLive(vikram);
      await composer(vikram).pressSequentially("@pr");
      await expect(menu(vikram).getByRole("option", { name: "Priya" })).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);

      const text = `axe mention ${stamp()}`;
      const { id } = await channelWithPriya(vikram);
      await postMessage(vikram, id, `${text} <@${PRIYA}>`);
      const priya = await userPage(browser, "priya@acme.test");
      await priya.setViewportSize({ width, height: 800 });
      await priya.goto(channelPath(id));
      await waitForLive(priya);
      await expect(row(priya, text)).toHaveAttribute("data-mentions-you", "true");
      await expectNoSeriousA11yViolations(priya);
    });
  }
});
