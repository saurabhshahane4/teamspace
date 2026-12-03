import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { openMoreActions } from "./support/message-actions";
import { channelPath, pair, postMessage, WORKSPACE } from "./support/notifications";
import { privateChannel } from "./support/join-requests";
import { frameGaps, watchFrame, watchNavigationsTo } from "./support/navigation";
import { live, messages, row, stamp } from "./support/polish";
import { sql } from "./support/users";
import { appBar, backButton, openSidebar, tabBar } from "./support/mobile";

// Slice 16 · message layout and app frame (docs/plans/slice-16.md §3.4; AC-78 to AC-82). Each test
// makes its own people and channel. Grouping and date-divider rules are unit-tested
// (src/lib/messages/layout.test.ts); these check them on the page.

const header = (page: Page) => page.locator("main header");
const rail = (page: Page) => page.getByRole("navigation", { name: "Workspace" });

test.describe("message layout @smoke", () => {
  test("AC-78 c5 AC-79 c6 · a day divider per day, and a quick second message from the same author is grouped under the first", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const old = `yesterday ${stamp()}`;
    const first = `first ${stamp()}`;
    const second = `second ${stamp()}`;
    const earlier = await postMessage(a.page, channel.id, old);
    await postMessage(a.page, channel.id, first);
    await postMessage(a.page, channel.id, second);
    sql(
      `update public.message set created_at = now() - interval '1 day' where id = '${earlier.id}'`,
    );

    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    const days = messages(b.page).locator("[data-date-divider]");
    await expect(days).toHaveText(["Yesterday", "Today"]);
    // The first of today's messages starts a group (the divider breaks it); the next one joins.
    await expect(row(b.page, first)).toHaveAttribute("data-group-start", "true");
    await expect(row(b.page, first).getByRole("button", { name: a.user.name })).toBeVisible();
    await expect(row(b.page, second)).toHaveAttribute("data-grouped", "true");
    await expect(row(b.page, second).getByRole("button", { name: a.user.name })).toHaveCount(0);
    // The grouped message's time shows in the gutter on hover.
    const gutterTime = row(b.page, second).locator("[data-gutter-time]");
    await b.page.mouse.move(0, 0);
    await expect(gutterTime).toHaveCSS("opacity", "0");
    await row(b.page, second).hover();
    await expect(gutterTime).toHaveCSS("opacity", "1");
  });

  test("AC-80 c6 · the action bar works by keyboard; Copy link opens the message highlighted", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const text = `act on me ${stamp()}`;
    const message = await postMessage(a.page, channel.id, text);
    await b.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    const bar = row(b.page, text).getByRole("group", { name: "Message actions" });
    await row(b.page, text).getByRole("button", { name: "Add reaction" }).focus();
    await expect(bar).toBeVisible();
    await b.page.keyboard.press("Tab");
    await expect(bar.getByRole("button", { name: "Reply in thread" })).toBeFocused();
    await b.page.keyboard.press("Tab");
    await expect(bar.getByRole("button", { name: "Save message" })).toBeFocused();
    await b.page.keyboard.press("Tab");
    const more = bar.getByRole("button", { name: "More actions" });
    await expect(more).toBeFocused();
    await b.page.keyboard.press("Enter");
    const menu = bar.getByRole("menu", { name: "More actions" });
    // A member who didn't write it: Mark unread (Slice 18, AC-88), Remind me (Slice 19, AC-94), Pin
    // and Copy link, no Edit or Delete (no Follow thread: the message has no replies).
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Mark unread",
      "Remind me about this",
      "Pin message",
      "Copy link",
    ]);
    await expect(menu.getByRole("menuitem", { name: "Mark unread" })).toBeFocused();
    await b.page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Remind me about this" })).toBeFocused();
    await b.page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Pin message" })).toBeFocused();
    await b.page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
    await b.page.keyboard.press("ArrowDown"); // wraps
    await expect(menu.getByRole("menuitem", { name: "Mark unread" })).toBeFocused();
    await expectNoSeriousA11yViolations(b.page);
    await b.page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();

    await b.page.keyboard.press("Enter");
    await b.page.keyboard.press("End");
    await b.page.keyboard.press("Enter");
    // AC-100: a toast says so.
    await expect(b.page.locator("[data-toast]", { hasText: "Link copied" })).toBeVisible();
    const link = await b.page.evaluate(() => navigator.clipboard.readText());
    expect(link).toContain(`/w/${WORKSPACE}/c/${channel.id}?at=${message.id}`);
    await b.page.goto(link);
    await expect(row(b.page, text)).toHaveAttribute("data-search-target", "true");
  });

  test("AC-80 c7 · the author's menu has Edit and Delete", async ({ browser }) => {
    const { a, channel } = await pair(browser);
    const text = `mine ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await a.page.goto(channelPath(channel.id));
    await live(a.page);
    const menu = await openMoreActions(row(a.page, text));
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Mark unread", // Slice 18 (AC-88): members, own messages too
      "Remind me about this", // Slice 19 (AC-94): anyone who can read it
      "Pin message",
      "Copy link",
      "Edit message",
      "Delete message",
    ]);
  });
});

test.describe("conversation header and app frame @smoke", () => {
  test("AC-81 c1 · one row: the name opens the details, the topic shows in full on hover, member avatars and count, the pins", async ({
    browser,
  }) => {
    const { a, channel } = await pair(browser);
    const topic = `A long topic for the header that keeps going so it must be shortened ${stamp()}`;
    const response = await a.page.request.fetch(`/api/channels/${channel.id}`, {
      method: "PATCH",
      headers: { origin: "http://localhost:3000" },
      data: { topic },
    });
    expect(response.status()).toBe(200);
    await a.page.goto(channelPath(channel.id));
    await live(a.page);

    const bar = header(a.page);
    await expect(bar.getByRole("heading", { level: 1, name: `#${channel.name}` })).toBeVisible();
    await expect(bar.getByRole("img", { name: "Private channel" })).toBeVisible();
    const topicButton = bar.getByRole("button", { name: `Topic: ${topic}` });
    await expect(topicButton).toHaveCSS("white-space", "nowrap");
    await topicButton.hover();
    await expect(topicButton).toHaveCSS("white-space", "normal");
    const members = bar.getByRole("button", { name: "2 members" });
    await expect(members.locator("[data-face-stack] [data-avatar]")).toHaveCount(2);
    await expect(bar.getByRole("button", { name: /^Pins/ })).toBeVisible();
    // Everything in one row: the header keeps its fixed height.
    const box = await bar.boundingBox();
    expect(box!.height).toBeLessThan(60);

    await bar.getByRole("button", { name: `#${channel.name}` }).click();
    await expect(a.page.getByRole("dialog").getByRole("list", { name: "Members" })).toBeVisible();
  });

  test("AC-82 c4 · the rail has the workspace initial, Home, Activity and Saved; the top bar searches and holds the avatar", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    // Bob reads a channel of his own, so the shared one is only a sidebar entry for him.
    const mine = await privateChannel(b.page);
    await b.page.goto(channelPath(mine.id));
    await live(b.page);

    await expect(rail(b.page).getByRole("img", { name: /^Workspace: / })).toBeVisible();
    await expect(rail(b.page).getByRole("link")).toHaveText([
      /^Home/,
      /^Activity/,
      /^Unreads/, // Slice 18 (AC-89)
      /^Threads/,
      /^Saved/,
    ]);
    await expect(rail(b.page).getByRole("link", { name: /^Home/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // A new message elsewhere marks Home, live.
    await postMessage(a.page, channel.id, `ping ${stamp()}`);
    await expect(rail(b.page).locator('[data-rail-mark="dot"]')).toBeVisible({ timeout: 10_000 });
    await expect(rail(b.page).getByRole("link", { name: /^Home/ })).toHaveAccessibleName(
      /unread messages/,
    );

    // One avatar button, in the top bar.
    await expect(b.page.getByRole("button", { name: /^Profile and status/ })).toHaveCount(1);
    await expect(
      b.page.locator("[data-top-bar]").getByRole("button", { name: /^Profile and status/ }),
    ).toBeVisible();
    const search = b.page.locator("[data-top-bar]").getByRole("link", { name: /^Search / });
    await expect(search).toContainText(/Ctrl K|⌘K/);
    await search.click();
    await expect(b.page).toHaveURL(new RegExp(`/w/${WORKSPACE}/search`));
    await expect(rail(b.page).getByRole("link", { name: /^Home/ })).not.toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("AC-82 c6 · Home goes straight back to the last conversation, never through /w/:id, without a blank frame", async ({
    browser,
  }) => {
    const { b } = await pair(browser);
    const mine = await privateChannel(b.page);
    await b.page.goto(channelPath(mine.id));
    await live(b.page);

    await rail(b.page)
      .getByRole("link", { name: /^Activity/ })
      .click();
    await expect(b.page).toHaveURL(new RegExp(`/w/${WORKSPACE}/activity`));
    const home = rail(b.page).getByRole("link", { name: /^Home/ });
    // A real link to the conversation, so it opens in a new tab as well.
    await expect(home).toHaveAttribute("href", channelPath(mine.id));
    // Unreads and Threads (AC-89) aren't conversations: Home still points at the last one.
    for (const [name, path] of [
      [/^Unreads/, "unreads"],
      [/^Threads/, "threads"],
      [/^Activity/, "activity"],
    ] as const) {
      await rail(b.page).getByRole("link", { name }).click();
      await expect(b.page).toHaveURL(new RegExp(`/w/${WORKSPACE}/${path}`));
      await expect(home).toHaveAttribute("href", channelPath(mine.id));
    }
    const workspacePage = watchNavigationsTo(b.page, `/w/${WORKSPACE}`);
    await watchFrame(b.page);

    await home.click();
    await expect(b.page).toHaveURL(channelPath(mine.id));
    await expect(b.page.getByRole("heading", { name: `#${mine.name}` })).toBeVisible();
    expect(workspacePage()).toEqual([]);
    expect(await frameGaps(b.page)).toBe(0);
  });

  for (const width of [360, 1280]) {
    test(`AC-82 c5 AC-81 c2 AC-103 c9 AC-110 c10 · frame, header and action bar pass axe at ${width} px; narrow puts the rail's places in the tabs and the Home tiles`, async ({
      browser,
    }) => {
      const { a, b, channel } = await pair(browser, { width });
      const text = `axe ${stamp()}`;
      await postMessage(a.page, channel.id, text);
      await postMessage(a.page, channel.id, `axe grouped ${stamp()}`);
      await b.page.goto(channelPath(channel.id));
      await live(b.page);
      if (width < 768) {
        // AC-103, AC-112: no rail and no top bar; the app bar with Back. AC-110, AC-111: Back
        // leads to Home, where the tab bar has Activity and the tiles Unreads, Threads and Saved.
        await expect(b.page.locator("[data-app-rail]")).toBeHidden();
        await expect(rail(b.page).filter({ visible: true })).toHaveCount(0);
        await expect(appBar(b.page)).toBeVisible();
        await expect(backButton(b.page)).toBeVisible();
        const lists = await openSidebar(b.page);
        await expect(tabBar(b.page).getByRole("link")).toHaveCount(4);
        await expect(b.page.locator("[data-tile]")).toHaveCount(3);
        await expect(lists.getByRole("navigation", { name: "Channels" })).toBeVisible();
        await expectNoSeriousA11yViolations(b.page);
        await b.page.goto(channelPath(channel.id));
        await live(b.page);
        // AC-105: one More actions button; its sheet's menu has Reply and Save.
        await expect(row(b.page, text).getByRole("button", { name: "More actions" })).toBeVisible();
        const menu = await openMoreActions(row(b.page, text));
        await expect(menu.getByRole("menuitem", { name: "Reply in thread" })).toBeVisible();
        await expect(menu.getByRole("menuitem", { name: "Save message" })).toBeVisible();
      } else {
        await expect(rail(b.page).filter({ visible: true })).toHaveCount(1);
        await expect(b.page.locator("[data-app-rail]")).toBeVisible();
        await row(b.page, text).hover();
      }
      await expectNoSeriousA11yViolations(b.page);
    });
  }
});
