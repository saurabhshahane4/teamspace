import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";
import { chooseMessageAction } from "./support/message-actions";

// Slice 5 PR 4 · thread panel and deleted placeholder (docs/plans/slice-5.md §3 PR 4).
// Every test posts its own parent with a random suffix; no seed message changes.

const WORKSPACE = "b0000000-0000-4000-8000-000000000001";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const FINANCE = "c0000000-0000-4000-8000-000000000002";
const channelPath = (id: string, thread?: string) =>
  `/w/${WORKSPACE}/c/${id}${thread ? `?thread=${thread}` : ""}`;

/** A signed-in API post from the page's context, honouring the rate limit (api.md §5). */
async function postMessage(page: Page, channelId: string, body: string, parentId?: string) {
  const origin = new URL(page.url()).origin;
  for (;;) {
    const response = await page.request.post(`/api/channels/${channelId}/messages`, {
      data: { body, clientMsgId: crypto.randomUUID(), ...(parentId ? { parentId } : {}) },
      headers: { origin },
    });
    if (response.status() !== 429) {
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string };
    }
    const { error } = await response.json();
    await page.waitForTimeout((error.retryAfter ?? 1) * 1000);
  }
}

async function userPage(browser: import("@playwright/test").Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  return page;
}

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const row = (page: Page, text: string) =>
  page
    .getByRole("region", { name: /^Messages in #/ })
    .locator("[data-message-id]", { hasText: text });
const panel = (page: Page) => page.getByRole("complementary", { name: "Thread" });

test.describe("thread panel @smoke", () => {
  test('AC-20 · Priya replies in a thread; the panel shows the reply and the parent shows "1 reply"', async ({
    browser,
  }) => {
    const priya = await userPage(browser, "priya@acme.test");
    const parent = `AC-20 parent ${stamp()}`;
    await postMessage(priya, GENERAL, parent);
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);

    await row(priya, parent).hover();
    await row(priya, parent).getByRole("button", { name: "Reply in thread" }).click();

    const thread = panel(priya);
    await expect(thread.getByRole("heading", { name: "Thread · #general" })).toBeVisible();
    await expect(thread.getByText(parent)).toBeVisible();
    await expect(priya).toHaveURL(/\?thread=[0-9a-f-]+$/);
    const reply = `AC-20 reply ${stamp()}`;
    await thread.getByRole("textbox", { name: "Reply" }).fill(reply);
    await thread.getByRole("textbox", { name: "Reply" }).press("Enter");

    await expect(thread.locator("[data-message-id]", { hasText: reply })).toBeVisible();
    await expect(thread.locator("li", { hasText: reply }).getByText("Not sent")).toHaveCount(0);
    await expect(row(priya, parent).getByRole("button", { name: "1 reply" })).toBeVisible();
    // A reply isn't a channel message (ADR-0008): it stays out of the channel list.
    await expect(row(priya, reply)).toHaveCount(0);

    await thread.getByRole("button", { name: "Close thread" }).click();
    await expect(panel(priya)).toHaveCount(0);
  });

  test("AC-20 · Vikram sees the count rise live and opens the thread from it", async ({
    browser,
  }) => {
    const priya = await userPage(browser, "priya@acme.test");
    const vikram = await userPage(browser, "vikram@acme.test");
    const parent = `AC-20 live parent ${stamp()}`;
    const { id } = await postMessage(priya, GENERAL, parent);
    await vikram.goto(channelPath(GENERAL));
    await waitForLive(vikram);
    await expect(row(vikram, parent)).toBeVisible();

    const reply = `AC-20 live reply ${stamp()}`;
    await postMessage(priya, GENERAL, reply, id);

    const summary = row(vikram, parent).getByRole("button", { name: "1 reply" });
    await expect(summary).toBeVisible({ timeout: 5_000 });
    await summary.click();
    await expect(vikram).toHaveURL(new RegExp(`\\?thread=${id}$`));
    await expect(panel(vikram).getByText(reply)).toBeVisible();

    // A second reply arrives live in the open panel.
    const second = `AC-20 live second ${stamp()}`;
    await postMessage(priya, GENERAL, second, id);
    await expect(panel(vikram).getByText(second)).toBeVisible({ timeout: 5_000 });
    await expect(row(vikram, parent).getByRole("button", { name: "2 replies" })).toBeVisible();
  });

  test('AC-20 · a parent with no replies shows "No replies yet"', async ({ browser }) => {
    const vikram = await userPage(browser, "vikram@acme.test");
    const parent = `AC-20 empty ${stamp()}`;
    const { id } = await postMessage(vikram, GENERAL, parent);

    await vikram.goto(channelPath(GENERAL, id));
    await waitForLive(vikram);

    await expect(panel(vikram).getByText(parent)).toBeVisible();
    await expect(panel(vikram).getByText("No replies yet")).toBeVisible();
  });

  test("AC-21 · Arjun (not joined) can't open #finance threads; the thread URL shows the admin-not-joined state without replies", async ({
    browser,
  }) => {
    const vikram = await userPage(browser, "vikram@acme.test");
    const parent = `AC-21 finance parent ${stamp()}`;
    const reply = `AC-21 finance reply ${stamp()}`;
    const { id } = await postMessage(vikram, FINANCE, parent);
    await postMessage(vikram, FINANCE, reply, id);

    const arjun = await userPage(browser, "arjun@acme.test");
    await arjun.goto(channelPath(FINANCE, id));

    await expect(arjun.getByRole("button", { name: "Join channel" })).toBeVisible();
    await expect(panel(arjun)).toHaveCount(0);
    await expect(arjun.getByText(parent)).toHaveCount(0);
    await expect(arjun.getByText(reply)).toHaveCount(0);
  });

  test('AC-36 · deleting a parent with replies leaves "This message was deleted." with its reply count, and the thread shows "The original message was deleted"', async ({
    browser,
  }) => {
    const priya = await userPage(browser, "priya@acme.test");
    const vikram = await userPage(browser, "vikram@acme.test");
    const parent = `AC-36 parent ${stamp()}`;
    const reply = `AC-36 reply ${stamp()}`;
    const { id } = await postMessage(priya, GENERAL, parent);
    await postMessage(vikram, GENERAL, reply, id);
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);

    const parentRow = priya.locator(`[data-message-id="${id}"]`);
    await chooseMessageAction(parentRow, "Delete message");
    await priya.getByRole("dialog").getByRole("button", { name: "Delete" }).click();

    await expect(parentRow.getByText("This message was deleted.")).toBeVisible();
    await expect(parentRow.getByText(parent)).toHaveCount(0);
    await parentRow.getByRole("button", { name: "1 reply" }).click();
    await expect(panel(priya).getByText("The original message was deleted")).toBeVisible();
    await expect(panel(priya).getByText(reply)).toBeVisible();

    // Vikram, opening the channel afterwards, gets the placeholder too.
    await vikram.goto(channelPath(GENERAL));
    await waitForLive(vikram);
    await expect(
      vikram.locator(`[data-message-id="${id}"]`).getByText("This message was deleted."),
    ).toBeVisible();
  });
});

test.describe("thread panel accessibility @smoke", () => {
  for (const width of [360, 1280]) {
    test(`NFR-06 · SCR-05 default, empty and parent deleted pass axe at ${width} px`, async ({
      browser,
    }) => {
      const vikram = await userPage(browser, "vikram@acme.test");
      await vikram.setViewportSize({ width, height: 800 });
      const withReplies = await postMessage(vikram, GENERAL, `axe parent ${stamp()}`);
      await postMessage(vikram, GENERAL, `axe reply ${stamp()}`, withReplies.id);
      const empty = await postMessage(vikram, GENERAL, `axe empty ${stamp()}`);
      const deleted = await postMessage(vikram, GENERAL, `axe deleted ${stamp()}`);
      await postMessage(vikram, GENERAL, `axe kept reply ${stamp()}`, deleted.id);
      const origin = new URL(vikram.url()).origin;
      const removed = await vikram.request.delete(`/api/messages/${deleted.id}`, {
        headers: { origin },
      });
      expect(removed.status()).toBe(204);

      for (const [id, text] of [
        [withReplies.id, "axe reply"],
        [empty.id, "No replies yet"],
        [deleted.id, "The original message was deleted"],
      ] as const) {
        await vikram.goto(channelPath(GENERAL, id));
        await waitForLive(vikram);
        await expect(panel(vikram).getByText(text)).toBeVisible();
        await expectNoSeriousA11yViolations(vikram);
      }
    });
  }
});
