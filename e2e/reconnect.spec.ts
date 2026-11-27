import { expect, test, type Browser, type Page, type WebSocketRoute } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn, waitForLive } from "./support/auth";

// Slice 2 · reconnect and catch-up (docs/plans/slice-2.md §3 PR 6; NFR-Reconnect, hld §4.5).
// context.setOffline doesn't reliably drop an open WebSocket in Chromium (plan §5 risk), so the
// Realtime socket goes through page.routeWebSocket and the test closes it, refusing reconnects
// until it's "back online". HTTP is cut with setOffline at the same time.

const GENERAL = "c0000000-0000-4000-8000-000000000001";
const REALTIME = /\/realtime\/v1\/websocket/;
const row = (page: Page, text: string) => page.locator("[data-message-id]", { hasText: text });
const banner = (page: Page) => page.getByRole("status").filter({ hasText: "Reconnecting…" });

/** Routes the page's Realtime socket so the test can drop it and keep it down. */
async function controlRealtime(page: Page) {
  let down = false;
  const open: { client: WebSocketRoute; server: WebSocketRoute }[] = [];
  await page.routeWebSocket(REALTIME, (client) => {
    if (down) return void client.close({ code: 1006, reason: "offline" }).catch(() => {});
    open.push({ client, server: client.connectToServer() });
  });
  return {
    async drop() {
      down = true;
      await page.context().setOffline(true);
      for (const { client, server } of open.splice(0)) {
        await server.close().catch(() => {});
        await client.close({ code: 1006, reason: "offline" }).catch(() => {});
      }
    },
    async restore() {
      down = false;
      await page.context().setOffline(false);
    },
  };
}

/** An API call as the page's user (cookies), with the Origin the API requires. */
async function api(page: Page, method: "POST" | "PATCH" | "DELETE", path: string, data?: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.fetch(path, { method, data, headers: { origin } });
}

async function priyaPosts(page: Page, body: string): Promise<string> {
  const response = await api(page, "POST", `/api/channels/${GENERAL}/messages`, {
    body,
    clientMsgId: crypto.randomUUID(),
  });
  expect(response.status()).toBe(201);
  return (await response.json()).id;
}

async function vikramWithControl(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const realtime = await controlRealtime(page);
  await signIn(page, "vikram@acme.test");
  await waitForLive(page);
  return { page, realtime };
}

test.describe("reconnect and catch-up @smoke", () => {
  test('NFR-Reconnect · Vikram goes offline: "Reconnecting…" within 3 s; Priya posts, edits and deletes; back online, Vikram sees exactly the result, no duplicates', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const stamp = Date.now();
    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    const kept = await priyaPosts(priya, `To be edited ${stamp}`);
    const doomed = await priyaPosts(priya, `To be deleted ${stamp}`);

    const { page: vikram, realtime } = await vikramWithControl(browser);
    await expect(row(vikram, `To be edited ${stamp}`)).toBeVisible();
    await expect(row(vikram, `To be deleted ${stamp}`)).toBeVisible();

    await realtime.drop();
    await expect(banner(vikram)).toBeVisible({ timeout: 3_000 });

    await priyaPosts(priya, `Posted while away ${stamp}`);
    expect(
      (
        await api(priya, "PATCH", `/api/messages/${kept}`, {
          body: `Edited while away ${stamp}`,
        })
      ).status(),
    ).toBe(200);
    expect((await api(priya, "DELETE", `/api/messages/${doomed}`)).status()).toBe(204);
    await expect(row(vikram, `Posted while away ${stamp}`)).toHaveCount(0);

    await realtime.restore();

    await expect(banner(vikram)).toHaveCount(0, { timeout: 30_000 });
    await expect(row(vikram, `Posted while away ${stamp}`)).toHaveCount(1);
    await expect(vikram.locator(`[data-message-id="${kept}"]`)).toContainText(
      `Edited while away ${stamp}`,
    );
    await expect(vikram.locator(`[data-message-id="${kept}"]`)).toContainText("(edited)");
    await expect(vikram.locator(`[data-message-id="${doomed}"]`)).toHaveCount(0);
    const ids = await vikram
      .locator("[data-message-id]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-message-id")));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("AC-31 · a message sent while offline is posted once after reconnecting", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { page: vikram, realtime } = await vikramWithControl(browser);
    const text = `Queued offline ${Date.now()}`;

    await realtime.drop();
    await expect(banner(vikram)).toBeVisible({ timeout: 3_000 });
    const composer = vikram.getByRole("textbox", { name: "Message #general" });
    await composer.fill(text);
    await composer.press("Enter");

    // Queued: stays "Sending", never "Not sent", while the connection is down (hld §4.5).
    await expect(row(vikram, text)).toBeVisible();
    await expect(row(vikram, text)).toHaveAttribute("data-message-id", /^pending:/);
    await expect(row(vikram, text).getByText("Not sent")).toHaveCount(0);

    await realtime.restore();

    await expect(banner(vikram)).toHaveCount(0, { timeout: 30_000 });
    await expect(row(vikram, text)).not.toHaveAttribute("data-message-id", /^pending:/, {
      timeout: 10_000,
    });
    await expect(row(vikram, text).getByText("Not sent")).toHaveCount(0);
    await vikram.reload();
    await waitForLive(vikram);
    await expect(row(vikram, text)).toHaveCount(1);
  });

  for (const width of [360, 1280]) {
    test(`a11y · the reconnecting banner has no serious axe violations (${width} px)`, async ({
      browser,
    }) => {
      const { page: vikram, realtime } = await vikramWithControl(browser);
      await vikram.setViewportSize({ width, height: 800 });

      await realtime.drop();
      await expect(banner(vikram)).toBeVisible({ timeout: 3_000 });
      // axe runs in the page; it needs no network.
      await expectNoSeriousA11yViolations(vikram);
      await realtime.restore();
    });
  }
});
