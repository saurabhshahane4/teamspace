import { expect, test, type Browser } from "@playwright/test";
import { THEMES, expectNoSeriousA11yViolations } from "./support/a11y";
import { signInAs } from "./support/join-requests";
import { appBar, drawer, menuButton, openSidebar } from "./support/mobile";
import {
  channelPath,
  live,
  postMessage,
  privateChannel,
  row,
  stamp,
  WORKSPACE,
} from "./support/polish";
import { createUser } from "./support/users";

// Slice 21 · the tablet frame (docs/plans/slice-21.md §5.4; AC-104, AC-108). Runs in the `tablet`
// project only (iPad Mini portrait: 768 × 1024, touch). The rail and top bar stay; the channel
// sidebar is the drawer, opened from the top bar; desktop density stays from 768 px.

test.skip(({ isMobile, viewport }) => !isMobile || (viewport?.width ?? 0) < 768, "tablet project");

async function tablet(browser: Browser, prefix: string) {
  const user = createUser(prefix, WORKSPACE);
  // No viewport here: the project's device applies.
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, user.email);
  return { user, page };
}

test.describe("tablet frame", () => {
  test("AC-104 c1 · the rail and top bar stay; the sidebar is a drawer from the top bar's menu button; the thread is an overlay @smoke", async ({
    browser,
  }) => {
    const { page } = await tablet(browser, "tab");
    const first = await privateChannel(page);
    const second = await privateChannel(page);
    const parent = await postMessage(page, first.id, `tablet ${stamp()}`);
    await postMessage(page, first.id, `reply ${stamp()}`, parent.id);
    await page.goto(channelPath(first.id));
    await live(page);

    await expect(page.locator("[data-top-bar]")).toBeVisible();
    await expect(page.locator("[data-app-rail]")).toBeVisible();
    await expect(appBar(page)).toBeHidden();
    await expect(
      page.locator("aside").filter({ has: page.locator("[data-sidebar-item]") }),
    ).toBeHidden();
    await expect(
      page.locator("[data-top-bar]").getByRole("button", { name: /^Open sidebar/ }),
    ).toBeVisible();

    const sidebar = await openSidebar(page);
    // The rail shows its entries already: the drawer holds only the channel list.
    await expect(sidebar.locator("[data-drawer-rail]")).toBeHidden();
    const channels = sidebar.getByRole("navigation", { name: "Channels" });
    await channels.getByRole("link", { name: new RegExp(second.name) }).click();
    await expect(page).toHaveURL(channelPath(second.id));
    await expect(drawer(page)).toBeHidden();

    // The thread panel is an overlay at the right, not full screen.
    await page.goto(`${channelPath(first.id)}?thread=${parent.id}`);
    const thread = page.getByRole("complementary", { name: "Thread" });
    await expect(thread).toBeVisible();
    const box = (await thread.boundingBox())!;
    expect(box.x).toBeGreaterThan(0);
    expect(box.width).toBeLessThan(page.viewportSize()!.width / 2 + 1);
  });

  test("AC-104 c2 AC-108 c4 · desktop density stays from 768 px (28 px sidebar rows); on touch the message actions are the sheet", async ({
    browser,
  }) => {
    const { page } = await tablet(browser, "den");
    const channel = await privateChannel(page);
    const text = `dense ${stamp()}`;
    await postMessage(page, channel.id, text);
    await page.goto(channelPath(channel.id));
    await live(page);

    const sidebar = await openSidebar(page);
    const link = sidebar.getByRole("link", { name: new RegExp(channel.name) });
    expect(Math.round((await link.boundingBox())!.height)).toBe(28);
    await page.keyboard.press("Escape");
    await expect(menuButton(page)).toBeFocused();

    // MR-10: a touch tablet has no hover, so the hover bar gives way to the More actions button
    // and its sheet (AC-105), as on a phone.
    await expect(row(page, text).locator("[data-action-bar]")).toBeHidden();
    await row(page, text).getByRole("button", { name: "More actions" }).click();
    const sheet = page.getByRole("dialog", { name: "Message actions" });
    await expect(sheet.getByRole("menuitem", { name: "Reply in thread" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });
});

test.describe("tablet accessibility", () => {
  for (const colorScheme of THEMES) {
    test(`AC-104 · the frame and the open drawer pass axe at 768 px (${colorScheme})${colorScheme === "light" ? " @smoke" : ""}`, async ({
      browser,
    }) => {
      const { page } = await tablet(browser, "tax");
      await page.emulateMedia({ colorScheme });
      const channel = await privateChannel(page);
      await page.goto(channelPath(channel.id));
      await live(page);
      await expectNoSeriousA11yViolations(page);
      await openSidebar(page);
      await expectNoSeriousA11yViolations(page);
    });
  }
});
