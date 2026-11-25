import { expect, test, type Page } from "@playwright/test";
import { signIn, waitForLive } from "./support/auth";

// Slice 2 · send reliability (docs/plans/slice-2.md §3 PR 5): "Not sent" with Retry (AC-31) and
// the composer's length limit (AC-41).

const POST_MESSAGES = /\/api\/channels\/[^/]+\/messages$/;
const row = (page: Page, text: string) => page.locator("[data-message-id]", { hasText: text });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message #general" });

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

/** After a reload, the server's copy: how many rows carry this text. */
async function storedCount(page: Page, text: string, { live = true } = {}) {
  await page.reload();
  if (live) await waitForLive(page);
  else await expect(composer(page)).toBeVisible();
  return row(page, text).count();
}

test.describe("send reliability @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "priya@acme.test");
    await waitForLive(page);
  });

  test('AC-31 · a send that fails (network blocked) shows "Not sent" with Retry; Retry posts once and the row confirms', async ({
    page,
  }) => {
    const text = `Blocked send ${Date.now()}`;
    await page.route(POST_MESSAGES, (route) => route.abort("internetdisconnected"));

    await send(page, text);

    const mine = row(page, text);
    await expect(mine.getByText("Not sent")).toBeVisible();
    const retry = mine.getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();

    await page.unroute(POST_MESSAGES);
    await retry.click();

    await expect(mine.getByText("Not sent")).toHaveCount(0);
    await expect(mine.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(mine).not.toHaveAttribute("data-message-id", /^pending:/);
    expect(await storedCount(page, text)).toBe(1);
  });

  test("AC-31 · a 429 rate_limited keeps the message as Not sent", async ({ page }) => {
    const text = `Too fast ${Date.now()}`;
    await page.route(POST_MESSAGES, (route) =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "rate_limited",
            message: "Too many requests. Try again shortly.",
            requestId: "r",
            retryAfter: 3,
          },
        }),
      }),
    );

    await send(page, text);

    await expect(row(page, text).getByText("Not sent")).toBeVisible();
    await expect(row(page, text).getByRole("button", { name: "Retry" })).toBeVisible();
  });

  test("AC-41 · the counter appears at 3,500 characters and Send is disabled at 4,001", async ({
    page,
  }) => {
    const sendButton = page.getByRole("button", { name: "Send" });

    await composer(page).fill("a".repeat(3499));
    await expect(page.getByText(/\/ 4,000/)).toHaveCount(0);

    await composer(page).fill("a".repeat(3500));
    await expect(page.getByText("3,500 / 4,000")).toBeVisible();
    await expect(sendButton).toBeEnabled();

    const tooLong = `${Date.now()} ${"a".repeat(4001)}`;
    await composer(page).fill(tooLong);
    await expect(
      page.getByText(`${[...tooLong].length.toLocaleString("en-US")} / 4,000`),
    ).toBeVisible();
    await expect(sendButton).toBeDisabled();
    await composer(page).press("Enter");
    await expect(composer(page)).toHaveValue(tooLong);
    await expect(row(page, tooLong.slice(0, 13))).toHaveCount(0);
  });

  test("AC-41 · a 413 from the server keeps the text in the composer", async ({ page }) => {
    const text = `Server says too long ${Date.now()}`;
    await page.route(POST_MESSAGES, (route) =>
      route.fulfill({
        status: 413,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "message_too_long",
            message: "Messages can be up to 4,000 characters.",
            requestId: "r",
          },
        }),
      }),
    );

    await send(page, text);

    await expect(composer(page)).toHaveValue(text);
    await expect(row(page, text)).toHaveCount(0);
    await expect(page.getByText("Messages can be up to 4,000 characters.")).toBeVisible();
  });
});

test.describe("send reliability without realtime @smoke", () => {
  test("AC-31 · a retry after a lost response (request reached the server) does not create a duplicate", async ({
    page,
  }) => {
    // The stored message's message.created would confirm the row by clientMsgId before the user
    // could retry: stub the Realtime socket so only the Retry can confirm it.
    await page.routeWebSocket(/\/realtime\/v1\/websocket/, () => {});
    await signIn(page, "priya@acme.test");
    await expect(composer(page)).toBeVisible();
    const text = `Lost response ${Date.now()}`;
    let reached = 0;
    await page.route(POST_MESSAGES, async (route) => {
      await route.fetch(); // the server stores the message…
      reached++;
      await route.abort("connectionreset"); // …but the response never arrives
    });

    await send(page, text);
    await expect(row(page, text).getByText("Not sent")).toBeVisible();
    expect(reached).toBe(1);

    await page.unroute(POST_MESSAGES);
    await row(page, text).getByRole("button", { name: "Retry" }).click();

    await expect(row(page, text).getByText("Not sent")).toHaveCount(0);
    await expect(row(page, text)).toHaveCount(1);
    expect(await storedCount(page, text, { live: false })).toBe(1);
  });
});
