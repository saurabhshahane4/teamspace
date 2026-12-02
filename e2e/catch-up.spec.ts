import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { waitForLive } from "./support/auth";
import { chooseMessageAction, openMoreActions } from "./support/message-actions";
import {
  addMember,
  channelPath,
  postMessage,
  privateChannel,
  requesterPage,
  stamp,
  WORKSPACE,
} from "./support/polish";

// Slice 18 · Unreads and Threads (docs/plans/slice-18.md §3.4; AC-86 to AC-90). Every person here is
// a user made for the test (in no channel to start with), so "Mark all as read" and follows never
// touch another worker's channels or the seed users' read positions.

const unreadsPath = `/w/${WORKSPACE}/unreads`;
const threadsPath = `/w/${WORKSPACE}/threads`;

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Channels" }).first();
const sidebarLink = (page: Page, name: string) =>
  sidebar(page).getByRole("link", { name: new RegExp(name) });

/** A writer and a reader made for the test, with a private channel of the writer's holding both. */
async function pair(browser: Browser) {
  const writer = await requesterPage(browser, "cuw");
  const reader = await requesterPage(browser, "cur");
  const channel = await privateChannel(writer.page);
  await addMember(writer.page, channel.id, reader.user.id);
  // The reader's own channel: a conversation page to sit on with live sidebar counts.
  const home = await privateChannel(reader.page);
  return { writer, reader, channel, home };
}

/** A second tab of the reader's (same browser context: same session, same BroadcastChannel). */
async function secondTab(page: Page, path: string) {
  const tab = await page.context().newPage();
  await tab.goto(path);
  return tab;
}

test.describe("Unreads (SCR-19) @smoke", () => {
  test("AC-86 c1 c4 · lists unread messages; Mark all as read clears the sidebar in another tab (AC-89)", async ({
    browser,
  }) => {
    const { writer, reader, channel, home } = await pair(browser);
    const first = `first unread ${stamp()}`;
    const second = `second unread ${stamp()}`;
    await postMessage(writer.page, channel.id, first);
    await postMessage(writer.page, channel.id, second);

    // Tab 1: a conversation page, with the sidebar's live counts.
    await reader.page.goto(channelPath(home.id));
    await waitForLive(reader.page);
    await expect(sidebarLink(reader.page, channel.name)).toHaveAttribute("data-unread", "true");
    await expect(sidebar(reader.page).locator("[data-unreads-badge]")).toHaveText(/^1\b/);

    // Tab 2: Unreads.
    const unreads = await secondTab(reader.page, unreadsPath);
    const section = unreads.locator(`[data-unread-conversation="${channel.id}"]`);
    await expect(section.getByText(first)).toBeVisible();
    await expect(section.getByText(second)).toBeVisible();
    await expectNoSeriousA11yViolations(unreads);

    await unreads.getByRole("button", { name: "Mark all as read" }).click();
    await expect(unreads.locator("[data-unreads-empty]")).toBeVisible();

    // AC-86 c4: the other tab's sidebar clears without a reload (read_state.updated).
    await expect(sidebarLink(reader.page, channel.name)).not.toHaveAttribute("data-unread", "true");
    await expect(sidebar(reader.page).locator("[data-unreads-badge]")).toHaveCount(0);
  });

  test("AC-86 c3 · Mark as read for one conversation leaves the others", async ({ browser }) => {
    const { writer, reader, channel } = await pair(browser);
    const other = await privateChannel(writer.page);
    await addMember(writer.page, other.id, reader.user.id);
    await postMessage(writer.page, channel.id, `in one ${stamp()}`);
    await postMessage(writer.page, other.id, `in other ${stamp()}`);

    await reader.page.goto(unreadsPath);
    await expect(reader.page.locator(`[data-unread-conversation="${channel.id}"]`)).toBeVisible();
    await reader.page.getByRole("button", { name: `Mark as read (${channel.name})` }).click();
    await expect(reader.page.locator(`[data-unread-conversation="${channel.id}"]`)).toHaveCount(0);
    await expect(reader.page.locator(`[data-unread-conversation="${other.id}"]`)).toBeVisible();
  });
});

test.describe("Mark unread (AC-88) @smoke", () => {
  test("AC-88 c1 c2 · Mark unread moves the line and makes the conversation bold in every tab", async ({
    browser,
  }) => {
    const { writer, reader, channel, home } = await pair(browser);
    const texts = [`one ${stamp()}`, `two ${stamp()}`, `three ${stamp()}`];
    for (const text of texts) await postMessage(writer.page, channel.id, text);

    // Tab 1 reads the channel (it is marked read on opening, AC-27).
    await reader.page.goto(channelPath(channel.id));
    await waitForLive(reader.page);
    const list = reader.page.getByRole("region", { name: /^Messages in #/ });
    await expect(list.getByText(texts[2])).toBeVisible();

    // Tab 2 sits on another conversation; the channel isn't bold there.
    const other = await secondTab(reader.page, channelPath(home.id));
    await waitForLive(other);
    await expect(sidebarLink(other, channel.name)).not.toHaveAttribute("data-unread", "true");

    const target = list.locator("[data-message-id]", { hasText: texts[1] });
    // AC-80: "Mark unread" is an item of the message's More menu (Slice 16, E-1).
    await chooseMessageAction(target, "Mark unread");

    // The "New messages" line sits above the marked message here…
    await expect(target).toHaveAttribute("data-first-unread", "true");
    await expect(list.locator("[data-new-messages]")).toBeVisible();
    // …and the other tab shows the channel bold with the count from there.
    await expect(sidebarLink(other, channel.name)).toHaveAttribute("data-unread", "true");
    await expect(sidebarLink(other, channel.name).locator("[data-unread-badge]")).toHaveText(
      /^2\b/,
    );
  });
});

test.describe("Threads (SCR-20) @smoke", () => {
  test("AC-87 c1 c4 · lists a followed thread with its unread mark and answers it inline", async ({
    browser,
  }) => {
    const { writer, reader, channel } = await pair(browser);
    const parent = await postMessage(writer.page, channel.id, `thread start ${stamp()}`);
    await postMessage(reader.page, channel.id, `reader reply ${stamp()}`, parent.id);
    const later = `writer reply ${stamp()}`;
    await postMessage(writer.page, channel.id, later, parent.id);

    await reader.page.goto(threadsPath);
    const card = reader.page.locator(`[data-followed-thread="${parent.id}"]`);
    await expect(card.getByText(later)).toBeVisible();
    await expect(card.locator("article")).toHaveAttribute("data-unread", "true");
    await expect(sidebar(reader.page).locator("[data-threads-badge]")).toHaveText(/^1\b/);
    await expectNoSeriousA11yViolations(reader.page);

    const answer = `inline answer ${stamp()}`;
    const box = card.getByLabel(`Reply in thread in ${channel.name}`);
    await box.fill(answer);
    await box.press("Enter");
    await expect(card.getByText(answer)).toBeVisible();
    // Replying marks the thread read (AC-87).
    await expect(card.locator("article")).not.toHaveAttribute("data-unread", "true");
    await expect(sidebar(reader.page).locator("[data-threads-badge]")).toHaveCount(0);
  });

  test("AC-90 c3 · AC-89 c1 · Follow thread from the More menu; the rail's Threads entry shows the mark", async ({
    browser,
  }) => {
    const { writer, reader, channel } = await pair(browser);
    const text = `follow me ${stamp()}`;
    const parent = await postMessage(writer.page, channel.id, text);
    await postMessage(writer.page, channel.id, `first ${stamp()}`, parent.id);

    await reader.page.goto(channelPath(channel.id));
    await waitForLive(reader.page);
    const list = reader.page.getByRole("region", { name: /^Messages in #/ });
    const message = list.locator("[data-message-id]", { hasText: text });

    // Not following yet: the menu offers to follow; choosing it flips the item.
    await chooseMessageAction(message, "Follow thread");
    const menu = await openMoreActions(message);
    await expect(
      menu.getByRole("menuitem", { name: "Unfollow thread", exact: true }),
    ).toBeVisible();
    await reader.page.keyboard.press("Escape");

    // A new reply in the followed thread lights the rail's Threads entry (AC-89).
    await postMessage(writer.page, channel.id, `second ${stamp()}`, parent.id);
    await reader.page.goto(`/w/${WORKSPACE}/unreads`);
    const rail = reader.page.getByRole("navigation", { name: "Workspace" });
    const threads = rail.getByRole("link", { name: /^Threads/ });
    await expect(threads.locator("[data-rail-mark]")).toHaveText(/1/);
    await threads.click();
    await expect(reader.page).toHaveURL(/\/threads$/);
    await expect(threads).toHaveAttribute("aria-current", "page");
    await expect(reader.page.locator(`[data-followed-thread="${parent.id}"]`)).toBeVisible();
  });

  test("AC-90 c3 c6 · unfollowing stops thread-reply Activity items; a mention still arrives", async ({
    browser,
  }) => {
    const { writer, reader, channel } = await pair(browser);
    const parent = await postMessage(reader.page, channel.id, `my thread ${stamp()}`);
    await postMessage(writer.page, channel.id, `first answer ${stamp()}`, parent.id);

    await reader.page.goto(`${channelPath(channel.id)}?thread=${parent.id}`);
    await waitForLive(reader.page);
    const panel = reader.page.getByRole("complementary", { name: "Thread" });
    const toggle = panel.locator("[data-thread-follow]");
    await expect(toggle).toHaveAttribute("data-thread-follow", "following");
    await toggle.click();
    await expect(toggle).toHaveAttribute("data-thread-follow", "not-following");

    const quiet = `after unfollow ${stamp()}`;
    await postMessage(writer.page, channel.id, quiet, parent.id);
    await reader.page.goto(`/w/${WORKSPACE}/activity`);
    const items = reader.page.locator("[data-activity-item]");
    await expect(reader.page.getByRole("heading", { name: "Activity" })).toBeVisible();
    await expect(items.filter({ hasText: quiet })).toHaveCount(0);

    // A mention in the unfollowed thread still arrives (and follows it again, FF-5).
    const loud = `asking you <@${reader.user.id}> ${stamp()}`;
    const mention = await postMessage(writer.page, channel.id, loud, parent.id);
    await reader.page.reload();
    await expect(reader.page.locator(`[data-activity-item][href*="${mention.id}"]`)).toHaveCount(1);
  });
});
