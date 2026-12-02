import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";
import { chooseMessageAction, openMoreActions } from "./support/message-actions";

// Slice 2 · history, avatars, edit and delete (docs/plans/slice-2.md §3 PR 4).

const WORKSPACE = "b0000000-0000-4000-8000-000000000001";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";
const channelPath = (id: string) => `/w/${WORKSPACE}/c/${id}`;

/** A signed-in API call from the page's context (cookies), with the Origin the API requires. */
async function postMessage(page: Page, channelId: string, body: string) {
  const origin = new URL(page.url()).origin;
  for (;;) {
    const response = await page.request.post(`/api/channels/${channelId}/messages`, {
      data: { body, clientMsgId: crypto.randomUUID() },
      headers: { origin },
    });
    if (response.status() !== 429) {
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string };
    }
    // docs/api.md §5: 10 messages per user per 10 s; wait as long as the server asks.
    const { error } = await response.json();
    await page.waitForTimeout((error.retryAfter ?? 1) * 1000);
  }
}

const list = (page: Page, channel: string) =>
  page.getByRole("region", { name: `Messages in #${channel}` });
const rows = (page: Page, channel: string) => list(page, channel).locator("[data-message-id]");
const row = (page: Page, text: string) => page.locator("[data-message-id]", { hasText: text });

test.describe("message history @smoke", () => {
  test("AC-17 · each row shows author, avatar and time, oldest first", async ({ browser }) => {
    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    const stamp = Date.now();
    await postMessage(priya, GENERAL, `AC-17 first ${stamp}`);
    await postMessage(priya, GENERAL, `AC-17 second ${stamp}`);

    const vikram = await (await browser.newContext()).newPage();
    await signIn(vikram, "vikram@acme.test");
    await waitForLive(vikram);

    const texts = await rows(vikram, "general").allInnerTexts();
    const first = texts.findIndex((t) => t.includes(`AC-17 first ${stamp}`));
    const second = texts.findIndex((t) => t.includes(`AC-17 second ${stamp}`));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);

    const latest = row(vikram, `AC-17 second ${stamp}`);
    // AC-78: a quick second message may be grouped under the first; the group's first row
    // (the nearest group start at or before it) shows the name and avatar.
    const id = await latest.getAttribute("data-message-id");
    const head = vikram
      .locator(
        `[data-group-start]:has(~ [data-message-id="${id}"]), [data-message-id="${id}"][data-group-start]`,
      )
      .last();
    await expect(head.getByText("Priya", { exact: true })).toBeVisible();
    await expect(latest).toContainText("Priya");
    const avatar = head.locator("[data-avatar]");
    await expect(avatar).toBeVisible();
    await expect(avatar).toHaveText("P");
    await expect(latest.locator("time").first()).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
  });

  test("AC-19 · opening a channel shows the latest 50; scrolling up loads the previous page in order", async ({
    browser,
  }) => {
    test.setTimeout(180_000); // seeding honours the rate limit (10 per 10 s)
    // #project-x and Meera: no other e2e test posts there or as her, so the window is exact.
    const meera = await (await browser.newContext()).newPage();
    await signIn(meera, "meera@acme.test");
    const run = `AC-19 ${Date.now()}`;
    const label = (n: number) => `${run} #${String(n).padStart(3, "0")}`;
    for (let n = 1; n <= 60; n++) await postMessage(meera, PROJECT_X, label(n));

    await meera.goto(channelPath(PROJECT_X));
    await waitForLive(meera);

    await expect(rows(meera, "project-x")).toHaveCount(50);
    await expect(row(meera, label(60))).toBeVisible();
    await expect(row(meera, label(11))).toHaveCount(1);
    await expect(row(meera, label(10))).toHaveCount(0);

    await list(meera, "project-x").evaluate((el) => (el.scrollTop = 0));

    await expect(row(meera, label(10))).toHaveCount(1);
    await expect(row(meera, label(1))).toHaveCount(1);
    const numbers = (await rows(meera, "project-x").allInnerTexts())
      .map((t) => t.match(new RegExp(`${run} #(\\d{3})`))?.[1])
      .filter(Boolean)
      .map(Number);
    expect(numbers).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  });
});

test.describe("edit and delete @smoke", () => {
  async function priyaAndVikram(browser: import("@playwright/test").Browser, text: string) {
    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    await postMessage(priya, GENERAL, text);
    await priya.reload();
    await waitForLive(priya);
    const vikram = await (await browser.newContext()).newPage();
    await signIn(vikram, "vikram@acme.test");
    await waitForLive(vikram);
    await expect(row(vikram, text)).toBeVisible();
    return { priya, vikram };
  }

  test('AC-18 · Priya edits her message; Vikram sees the new text and "(edited)" without reload', async ({
    browser,
  }) => {
    const text = `Standup at 10 ${Date.now()}`;
    const { priya, vikram } = await priyaAndVikram(browser, text);
    const mine = row(priya, text);
    const id = await mine.getAttribute("data-message-id");

    await chooseMessageAction(mine, "Edit message");
    const editor = priya.getByRole("textbox", { name: "Edit message" });
    await expect(editor).toBeFocused();
    await editor.fill(`${text} moved to 10:30`);
    await editor.press("Enter");

    await expect(priya.locator(`[data-message-id="${id}"]`)).toContainText("moved to 10:30");
    await expect(priya.locator(`[data-message-id="${id}"]`)).toContainText("(edited)");
    const theirs = vikram.locator(`[data-message-id="${id}"]`);
    await expect(theirs).toContainText(`${text} moved to 10:30`, { timeout: 5_000 });
    await expect(theirs).toContainText("(edited)");
  });

  test("AC-18 · Esc cancels an edit and keeps the original text", async ({ browser }) => {
    const text = `Keep me ${Date.now()}`;
    const { priya } = await priyaAndVikram(browser, text);
    const mine = row(priya, text);

    await chooseMessageAction(mine, "Edit message");
    const editor = priya.getByRole("textbox", { name: "Edit message" });
    await editor.fill("Discarded");
    await editor.press("Escape");

    await expect(editor).toHaveCount(0);
    await expect(row(priya, text)).not.toContainText("(edited)");
  });

  test("AC-18 · Priya deletes her message after confirming; it disappears for Vikram", async ({
    browser,
  }) => {
    const text = `Posted by mistake ${Date.now()}`;
    const { priya, vikram } = await priyaAndVikram(browser, text);
    const mine = row(priya, text);

    await chooseMessageAction(mine, "Delete message");
    const dialog = priya.getByRole("dialog", { name: "Delete message?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(row(priya, text)).toHaveCount(0);
    await expect(row(vikram, text)).toHaveCount(0, { timeout: 5_000 });
  });

  test("AC-18 · Esc closes the delete dialog and keeps the message", async ({ browser }) => {
    const text = `Not deleted ${Date.now()}`;
    const { priya } = await priyaAndVikram(browser, text);
    const mine = row(priya, text);

    await chooseMessageAction(mine, "Delete message");
    await expect(priya.getByRole("dialog", { name: "Delete message?" })).toBeVisible();
    await priya.keyboard.press("Escape");

    await expect(priya.getByRole("dialog")).toHaveCount(0);
    await expect(row(priya, text)).toHaveCount(1);
  });

  test("AC-18 · no Edit or Delete on someone else's message", async ({ browser }) => {
    const text = `Priya's own ${Date.now()}`;
    const { vikram } = await priyaAndVikram(browser, text);
    const theirs = row(vikram, text);

    const menu = await openMoreActions(theirs);
    await expect(menu.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /Edit message|Delete message/ })).toHaveCount(
      0,
    );
  });

  for (const width of [360, 1280]) {
    test(`a11y · editing state and delete dialog have no serious axe violations (${width} px)`, async ({
      browser,
    }) => {
      const text = `a11y ${width} ${Date.now()}`;
      const { priya } = await priyaAndVikram(browser, text);
      await priya.setViewportSize({ width, height: 800 });
      const mine = row(priya, text);

      await chooseMessageAction(mine, "Edit message");
      await expect(priya.getByRole("textbox", { name: "Edit message" })).toBeVisible();
      await expectNoSeriousA11yViolations(priya);
      await priya.keyboard.press("Escape");

      await chooseMessageAction(mine, "Delete message");
      await expect(priya.getByRole("dialog", { name: "Delete message?" })).toBeVisible();
      await expectNoSeriousA11yViolations(priya);
    });
  }
});
