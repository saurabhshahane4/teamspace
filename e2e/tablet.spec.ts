import { expect, test, type Browser } from "@playwright/test";
import { THEMES, expectNoSeriousA11yViolations } from "./support/a11y";
import { signInAs } from "./support/join-requests";
import { appBar, drawer, menuButton, openSidebar, tabBar } from "./support/mobile";
import { mention } from "./support/notifications";
import {
  addMember,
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

/** Two people on tablets in a private channel of the test's own; `a` made it. */
async function tabletPair(browser: Browser) {
  const a = await tablet(browser, "ana");
  const b = await tablet(browser, "bob");
  const channel = await privateChannel(a.page);
  await addMember(a.page, channel.id, b.user.id);
  return { a, b, channel };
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

test.describe("tablet drawer and tabs", () => {
  test("AC-104 c3 · the drawer closes with Esc, the scrim and a swipe to the left, and focus returns to the menu button (moved from the phone in Slice 22)", async ({
    browser,
  }) => {
    const { page } = await tablet(browser, "cls");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);

    await openSidebar(page);
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden();
    await expect(menuButton(page)).toBeFocused();

    // The scrim: anywhere right of the drawer.
    await openSidebar(page);
    const size = page.viewportSize()!;
    await page.mouse.click(size.width - 8, size.height / 2);
    await expect(drawer(page)).toBeHidden();

    // A swipe to the left of more than a third of its width (MR-3: the only gesture).
    const sidebar = await openSidebar(page);
    const box = (await sidebar.boundingBox())!;
    await sidebar.evaluate(
      (element, { from, to, y }) => {
        const init = {
          pointerType: "touch",
          pointerId: 9,
          isPrimary: true,
          bubbles: true,
          clientY: y,
        };
        element.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: from }));
        for (let x = from; x >= to; x -= 20) {
          element.dispatchEvent(new PointerEvent("pointermove", { ...init, clientX: x }));
        }
        element.dispatchEvent(new PointerEvent("pointerup", { ...init, clientX: to }));
      },
      { from: box.width - 20, to: box.width / 3 - 40, y: box.y + box.height / 2 },
    );
    await expect(drawer(page)).toBeHidden();
  });

  test("AC-104 c4 AC-103 c7 · the top bar's menu button shows a dot for unread messages elsewhere and a count for mentions elsewhere", async ({
    browser,
  }) => {
    const { a, b, channel } = await tabletPair(browser);
    const other = await privateChannel(b.page);
    await b.page.goto(channelPath(other.id));
    await live(b.page);
    const mark = (kind: string) => menuButton(b.page).locator(`[data-menu-mark="${kind}"]`);
    await expect(menuButton(b.page).locator("[data-menu-mark]")).toHaveCount(0);

    await postMessage(a.page, channel.id, `elsewhere ${stamp()}`);
    await expect(mark("dot")).toBeVisible({ timeout: 10_000 });
    await expect(menuButton(b.page)).toHaveAccessibleName(/unread messages/);

    await postMessage(a.page, channel.id, `${mention(b.user)} look ${stamp()}`);
    await expect(mark("count")).toHaveText(/^1/, { timeout: 10_000 });
    await expect(menuButton(b.page)).toHaveAccessibleName(/1 mention/);

    // Opening that conversation: it's on screen, so nothing is marked.
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await expect(menuButton(b.page).locator("[data-menu-mark]")).toHaveCount(0);
  });

  test("AC-110 c7 · from 768 px there is no tab bar, and the phone's tab pages open in the normal frame", async ({
    browser,
  }) => {
    const { user, page } = await tablet(browser, "tbs");
    for (const [path, heading] of [
      ["home", "Home"],
      ["dms", "Direct messages"],
      ["activity", "Activity"],
      ["you", user.name],
    ] as const) {
      await page.goto(`/w/${WORKSPACE}/${path}`);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(tabBar(page)).toBeHidden();
      await expect(appBar(page)).toBeHidden();
      await expect(page.locator("[data-top-bar]")).toBeVisible();
      await expect(page.locator("[data-app-rail]")).toBeVisible();
    }
    // The rail's Home is current on the Home and DMs pages.
    await expect(page.locator('[data-rail-entry="home"]')).not.toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goto(`/w/${WORKSPACE}/home`);
    await expect(page.locator('[data-rail-entry="home"]')).toHaveAttribute("aria-current", "page");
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
