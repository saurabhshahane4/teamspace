import { expect, test, type Locator } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  activityItem,
  activityLink,
  activityList,
  call,
  channelPath,
  expectActivityCount,
  focusTab,
  mention,
  pair,
  person,
  postMessage,
  profileButton,
  ready,
  shown,
  WORKSPACE,
} from "./support/notifications";
import { api, privateChannel } from "./support/join-requests";
import { live, stamp } from "./support/polish";
import { sql } from "./support/users";

// Slice 11 · activity, mute, do-not-disturb and browser notifications (docs/plans/slice-11.md §3.5;
// AC-51 to AC-54, ADR-0019). Each test makes its own users and channels.

const activityPath = `/w/${WORKSPACE}/activity`;
// Slice 13 gave the profile dialog a status picker with choices of its own ("30 minutes", "1 hour"):
// the do-not-disturb ones are looked up inside their group.
const dnd = (dialog: Locator) => dialog.getByRole("group", { name: "Do not disturb" });

test.describe("activity view @smoke", () => {
  test("AC-51 · a mention arrives live in the sidebar count and the list, opening it marks it read and jumps to the message", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    // Bob is on a page of his own, not the channel: the count must still be live there.
    const other = await privateChannel(b.page);
    await b.page.goto(channelPath(other.id));
    await live(b.page);
    await ready(b.page);
    await expectActivityCount(b.page, 0);

    const text = `please look ${stamp()}`;
    const posted = await postMessage(a.page, channel.id, `${mention(b.user)} ${text}`);
    await expectActivityCount(b.page, 1);

    await activityLink(b.page).click();
    await expect(b.page).toHaveURL(activityPath);
    await expect(b.page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
    const item = activityItem(b.page, text);
    await expect(item).toBeVisible();
    await expect(item).toHaveAttribute("data-unread", "true");
    await expect(item).toContainText(`${a.user.name} mentioned you in #${channel.name}`);
    // The mention shows as @Name, never as a token.
    await expect(item).not.toContainText("<@");

    await item.click();
    await expect(b.page).toHaveURL(new RegExp(`${channel.id}\\?at=${posted.id}`));
    await expect(b.page.locator(`[data-message-id="${posted.id}"]`)).toBeVisible();
    await expectActivityCount(b.page, 0);

    // Read now, still listed.
    await b.page.goto(activityPath);
    await expect(activityItem(b.page, text)).not.toHaveAttribute("data-unread", "true");
  });

  test("AC-51 · new direct messages and thread replies are listed, newest first, with unread marked", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await b.page.goto(activityPath);
    await ready(b.page);
    await expect(b.page.getByText("You're all caught up.")).toBeVisible();

    // Bob starts a thread; Ana replies in it, then writes to Bob directly.
    const top = await postMessage(b.page, channel.id, `my thread ${stamp()}`);
    const replyText = `a reply ${stamp()}`;
    await postMessage(a.page, channel.id, replyText, top.id);
    await expect(activityItem(b.page, replyText)).toBeVisible({ timeout: 10_000 });
    await expect(activityItem(b.page, replyText)).toContainText(
      `${a.user.name} replied in #${channel.name}`,
    );
    await expectActivityCount(b.page, 1);

    const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, { userIds: [b.user.id] });
    const dm = (await started.json()) as { id: string };
    const dmText = `direct hello ${stamp()}`;
    await postMessage(a.page, dm.id, dmText);
    await expect(activityItem(b.page, dmText)).toBeVisible({ timeout: 10_000 });
    await expect(activityItem(b.page, dmText)).toContainText("direct message");
    await expectActivityCount(b.page, 2);

    // Newest first.
    const items = activityList(b.page).locator("[data-activity-item]");
    await expect(items.first()).toContainText(dmText);
    await expect(items.nth(1)).toContainText(replyText);

    // Reading the conversation clears its item (AC-27), live.
    await b.page.goto(channelPath(dm.id));
    await live(b.page);
    await expectActivityCount(b.page, 1);

    // Opening the reply goes to its thread.
    await b.page.goto(activityPath);
    await activityItem(b.page, replyText).click();
    await expect(b.page).toHaveURL(new RegExp(`thread=${top.id}&reply=`));
    await expect(b.page.getByRole("complementary", { name: /Thread/ })).toBeVisible();
    await expectActivityCount(b.page, 0);
  });

  test("AC-51 · someone removed from a private channel loses its items and the count at once", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const text = `secret ${stamp()}`;
    await postMessage(a.page, channel.id, `${mention(b.user)} ${text}`);
    await b.page.goto(activityPath);
    await ready(b.page);
    await expect(activityItem(b.page, text)).toBeVisible();
    await expectActivityCount(b.page, 1);

    sql(
      `delete from public.channel_member where channel_id = '${channel.id}' and user_id = '${b.user.id}'`,
    );
    await expect(activityItem(b.page, text)).toHaveCount(0, { timeout: 10_000 });
    await expectActivityCount(b.page, 0);
    await b.page.reload();
    await expect(b.page.getByText("You're all caught up.")).toBeVisible();
  });

  test("AC-51 · items are read in another tab: the count clears here without a reload", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const text = `two tabs ${stamp()}`;
    const posted = await postMessage(a.page, channel.id, `${mention(b.user)} ${text}`);
    await b.page.goto(activityPath);
    await ready(b.page);
    await expectActivityCount(b.page, 1);

    const second = await b.context.newPage();
    await second.goto(activityPath);
    await ready(second);
    await activityItem(second, text).click();
    await expect(second).toHaveURL(new RegExp(`at=${posted.id}`));
    await expectActivityCount(b.page, 0);
    await expect(activityItem(b.page, text)).not.toHaveAttribute("data-unread", "true");
  });

  test("AC-51 · Activity has no serious accessibility violations at 360 and 1280 px (list and empty)", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { recorder: true });
    await b.page.goto(activityPath);
    await expect(b.page.getByText("You're all caught up.")).toBeVisible();
    await expect(b.page.getByRole("region", { name: "Notifications" })).toBeVisible();
    for (const width of [1280, 360]) {
      await b.page.setViewportSize({ width, height: 800 });
      await expectNoSeriousA11yViolations(b.page);
    }
    await postMessage(a.page, channel.id, `${mention(b.user)} axe ${stamp()}`);
    await expect(activityList(b.page).locator("[data-activity-item]")).toHaveCount(1, {
      timeout: 10_000,
    });
    for (const width of [360, 1280]) {
      await b.page.setViewportSize({ width, height: 800 });
      await expectNoSeriousA11yViolations(b.page);
    }
  });
});

test.describe("mute @smoke", () => {
  test("AC-53 · a muted channel isn't bold and shows no unread count, a mention still does, and Unmute restores it", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const home = await privateChannel(b.page);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await b.page.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(b.page.getByRole("button", { name: "Unmute", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await b.page.goto(channelPath(home.id));
    await live(b.page);
    await ready(b.page);

    const link = b.page
      .getByRole("navigation", { name: "Channels" })
      .first()
      .getByRole("link", { name: new RegExp(channel.name) });
    await expect(link).toContainText("(muted)");
    await postMessage(a.page, channel.id, `plain ${stamp()}`);
    await a.page.waitForTimeout(1_500);
    await expect(link).not.toHaveAttribute("data-unread", "true");
    await expect(link.locator("[data-unread-badge]")).toHaveCount(0);
    await expectActivityCount(b.page, 0);

    // A mention still counts, still shows its badge and counts in Activity.
    await postMessage(a.page, channel.id, `${mention(b.user)} urgent ${stamp()}`);
    await expect(link.locator("[data-mention-badge]")).toBeVisible({ timeout: 10_000 });
    await expectActivityCount(b.page, 1);

    // The muted state follows in another tab; unmuting brings the bold name back for new messages.
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await b.page.getByRole("button", { name: "Unmute", exact: true }).click();
    await expect(b.page.getByRole("button", { name: "Mute", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await b.page.goto(channelPath(home.id));
    await live(b.page);
    await postMessage(a.page, channel.id, `loud ${stamp()}`);
    await expect(link).toHaveAttribute("data-unread", "true", { timeout: 10_000 });
  });

  test("AC-53 · a muted conversation is quiet too, and the header button is axe-clean at 360 and 1280 px", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await b.page.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(b.page.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
    for (const width of [1280, 360]) {
      await b.page.setViewportSize({ width, height: 800 });
      await expectNoSeriousA11yViolations(b.page);
    }

    const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, {
      userIds: [b.user.id],
    });
    const dm = (await started.json()) as { id: string };
    await b.page.setViewportSize({ width: 1280, height: 800 });
    await b.page.goto(channelPath(dm.id));
    await live(b.page);
    await b.page.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(b.page.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await postMessage(a.page, dm.id, `quiet ${stamp()}`);
    await b.page.waitForTimeout(1_500);
    const link = b.page.locator(`a[data-sidebar-item][href$="/c/${dm.id}"]`).first();
    await expect(link).toHaveAttribute("data-muted", "true");
    await expect(link).not.toHaveAttribute("data-unread", "true");
  });
});

test.describe("do not disturb @smoke", () => {
  test("AC-54 · Do not disturb from the profile menu shows a mark on the avatar for others, and turning it off removes it", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await postMessage(a.page, channel.id, `hello ${stamp()}`);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    const mark = b.page.locator(`[data-message-id] [data-dnd]`);
    await expect(mark).toHaveCount(0);

    await a.page.goto(channelPath(channel.id));
    await live(a.page);
    await profileButton(a.page).click();
    const dialog = a.page.getByRole("dialog", { name: "Profile" });
    await dnd(dialog).getByRole("button", { name: "1 hour" }).click();
    await expect(dnd(dialog).getByRole("button", { name: "1 hour" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(dialog.getByText(/Do not disturb is on until/)).toBeVisible();
    await expect(a.page.locator("header [data-dnd]").first()).toBeVisible();

    // Another browser sees the mark on Ana's avatar, live.
    await expect(b.page.locator("[data-message-id] [data-dnd]").first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(b.page.getByRole("img", { name: "Do not disturb" }).first()).toBeVisible();

    await dialog.getByRole("button", { name: "Turn off" }).click();
    await expect(b.page.locator("[data-message-id] [data-dnd]")).toHaveCount(0, {
      timeout: 10_000,
    });
    await expect(dialog.getByText(/Do not disturb is on/)).toHaveCount(0);
  });

  test("AC-54 · each choice sets an end time: 30 minutes, 1 hour, until tomorrow 09:00, until turned off", async ({
    browser,
  }) => {
    const { a } = await pair(browser);
    await a.page.goto(`/w/${WORKSPACE}`);
    await profileButton(a.page).click();
    const dialog = a.page.getByRole("dialog", { name: "Profile" });
    const until = () => a.page.locator("[data-dnd-until]").first().getAttribute("data-dnd-until");

    await dnd(dialog).getByRole("button", { name: "30 minutes" }).click();
    await expect(dnd(dialog).getByRole("button", { name: "30 minutes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const thirty = Date.parse((await until()) ?? "");
    expect(thirty - Date.now()).toBeGreaterThan(29 * 60_000);
    expect(thirty - Date.now()).toBeLessThanOrEqual(30 * 60_000);

    await dialog.getByRole("button", { name: "Until tomorrow" }).click();
    await expect(dialog.getByRole("button", { name: "Until tomorrow" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const tomorrow = new Date((await until()) ?? "");
    const now = new Date();
    expect(tomorrow.getHours()).toBe(9);
    expect(tomorrow.getMinutes()).toBe(0);
    const diffDays = Math.round(
      (new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate()).getTime() -
        new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
        86_400_000,
    );
    expect(diffDays).toBe(1);

    await dialog.getByRole("button", { name: "Until I turn it off" }).click();
    await expect(dialog.getByText("Do not disturb is on until you turn it off")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Until I turn it off" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("AC-54 · the profile dialog with Do not disturb and the switch is axe-clean at 360 and 1280 px", async ({
    browser,
  }) => {
    const { page } = await person(browser, "dnd");
    await page.goto(`/w/${WORKSPACE}`);
    await profileButton(page).click();
    const dialog = page.getByRole("dialog", { name: "Profile" });
    await dnd(dialog).getByRole("button", { name: "30 minutes" }).click();
    await expect(dialog.getByRole("button", { name: "Turn off" })).toBeVisible();
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoSeriousA11yViolations(page);
    }
  });
});

test.describe("browser notifications @smoke", () => {
  test("AC-52 · the permission is asked for only on a click on Turn on, and Not now is remembered", async ({
    browser,
  }) => {
    const { b } = await pair(browser, { recorder: true });
    await b.page.goto(`/w/${WORKSPACE}`);
    const banner = b.page.getByRole("region", { name: "Notifications" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("while teamspace is open in a tab");
    expect(await b.page.evaluate(() => (window as unknown as { __asks: number }).__asks)).toBe(0);
    await banner.getByRole("button", { name: "Turn on" }).click();
    await expect(banner).toHaveCount(0);
    expect(await b.page.evaluate(() => (window as unknown as { __asks: number }).__asks)).toBe(1);
    await b.page.reload();
    await expect(b.page.getByRole("region", { name: "Notifications" })).toHaveCount(0);

    // Another person on another browser says "Not now": it stays away after a reload.
    const c = await person(browser, "cat", { recorder: true });
    await c.page.goto(`/w/${WORKSPACE}`);
    await c.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Not now" })
      .click();
    await c.page.reload();
    await expect(c.page.getByRole("region", { name: "Notifications" })).toHaveCount(0);
    expect(await c.page.evaluate(() => (window as unknown as { __asks: number }).__asks)).toBe(0);
  });

  test("AC-52 · an unfocused tab shows a notification for a mention, the text came from a read under RLS, and clicking it opens the message", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { recorder: true, permission: "granted" });
    await b.page.goto(`/w/${WORKSPACE}`);
    await b.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    await ready(b.page);

    // Focused: nothing.
    const quiet = `while looking ${stamp()}`;
    await postMessage(a.page, channel.id, `${mention(b.user)} ${quiet}`);
    await b.page.waitForTimeout(2_000);
    expect(await shown(b.page)).toEqual([]);

    // Not focused: one notification, plain text, the author's name.
    await focusTab(b.page, false);
    const text = `ping ${stamp()}`;
    const posted = await postMessage(a.page, channel.id, `${mention(b.user)} ${text}`);
    await expect.poll(async () => (await shown(b.page)).length, { timeout: 10_000 }).toBe(1);
    const [one] = await shown(b.page);
    expect(one.title).toContain(a.user.name);
    expect(one.title).toContain(`#${channel.name}`);
    expect(one.body).toContain(text);
    expect(one.body).not.toContain("<@");
    expect(one.tag).toBe(posted.id);

    // A click focuses the tab and opens the message.
    await b.page.evaluate(() => {
      const w = window as unknown as {
        __last: { onclick: (() => void) | null };
        __focused: boolean;
      };
      w.__focused = true;
      w.__last.onclick?.();
    });
    await expect(b.page).toHaveURL(new RegExp(`${channel.id}\\?at=${posted.id}`), {
      timeout: 10_000,
    });
  });

  test("AC-52 · a direct message notifies while unfocused; a notification isn't shown for what the person can't read", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { recorder: true, permission: "granted" });
    await b.page.goto(`/w/${WORKSPACE}`);
    await b.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    await ready(b.page);
    await focusTab(b.page, false);

    const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, { userIds: [b.user.id] });
    const dm = (await started.json()) as { id: string };
    const text = `private hello ${stamp()}`;
    await postMessage(a.page, dm.id, text);
    await expect.poll(async () => (await shown(b.page)).length, { timeout: 10_000 }).toBe(1);
    const [one] = await shown(b.page);
    expect(one.title).toBe(a.user.name);
    expect(one.body).toContain(text);

    // Bob loses access to the channel while a mention of him is recorded there (a stale event):
    // the text is read under RLS, finds no row, and nothing is shown.
    await postMessage(a.page, channel.id, `not for you ${stamp()}`);
    sql(
      `delete from public.channel_member where channel_id = '${channel.id}' and user_id = '${b.user.id}'`,
    );
    sql(`insert into public.message_mention (message_id, user_id, channel_id)
         select m.id, '${b.user.id}', m.channel_id from public.message m where m.channel_id = '${channel.id}' limit 1`);
    await b.page.waitForTimeout(2_000);
    expect(await shown(b.page)).toHaveLength(1);
  });

  test("AC-54 · no notification in Do not disturb, and one again after it is turned off", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { recorder: true, permission: "granted" });
    const home = await privateChannel(b.page);
    await b.page.goto(channelPath(home.id));
    await b.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    await ready(b.page);
    const set = await call(b.page, "PUT", "/api/me/dnd", { until: null });
    expect(set.status()).toBe(200);
    await expect(b.page.locator("header [data-dnd]").first()).toBeVisible({ timeout: 10_000 });
    await focusTab(b.page, false);

    await postMessage(a.page, channel.id, `${mention(b.user)} silent ${stamp()}`);
    await b.page.waitForTimeout(2_000);
    expect(await shown(b.page)).toEqual([]);
    // The badge still counts: do not disturb stops interruptions, not information.
    await expectActivityCount(b.page, 1);

    const off = await call(b.page, "DELETE", "/api/me/dnd");
    expect(off.status()).toBe(204);
    await b.page.waitForTimeout(500);
    await postMessage(a.page, channel.id, `${mention(b.user)} audible ${stamp()}`);
    await expect.poll(async () => (await shown(b.page)).length, { timeout: 10_000 }).toBe(1);
  });

  test("AC-53 · a muted conversation stays quiet but a mention in it notifies", async ({
    browser,
  }) => {
    const { a, b } = await pair(browser, { recorder: true, permission: "granted" });
    await b.page.goto(`/w/${WORKSPACE}`);
    await b.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    await ready(b.page);
    const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, { userIds: [b.user.id] });
    const dm = (await started.json()) as { id: string };
    const muted = await call(b.page, "PUT", `/api/channels/${dm.id}/mute`);
    expect(muted.status()).toBe(204);
    // The mute reaches this tab live (mute.changed), so the sidebar and the decision agree.
    await expect(
      b.page.locator(`a[data-sidebar-item][href$="/c/${dm.id}"]`).first(),
    ).toHaveAttribute("data-muted", "true", { timeout: 10_000 });
    await focusTab(b.page, false);

    await postMessage(a.page, dm.id, `muted hello ${stamp()}`);
    await b.page.waitForTimeout(2_000);
    expect(await shown(b.page)).toEqual([]);

    await postMessage(a.page, dm.id, `${mention(b.user)} you in particular ${stamp()}`);
    await expect.poll(async () => (await shown(b.page)).length, { timeout: 10_000 }).toBe(1);
  });

  test("AC-52 · with two tabs open only one shows the notification", async ({ browser }) => {
    const { a, b, channel } = await pair(browser, { recorder: true, permission: "granted" });
    await b.page.goto(`/w/${WORKSPACE}`);
    await b.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    const second = await b.context.newPage();
    await second.goto(`/w/${WORKSPACE}`);
    await ready(b.page);
    await ready(second);
    await focusTab(b.page, false);
    await focusTab(second, false);

    await postMessage(a.page, channel.id, `${mention(b.user)} once ${stamp()}`);
    await expect
      .poll(async () => (await shown(b.page)).length + (await shown(second)).length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(1);
    await b.page.waitForTimeout(2_000);
    expect((await shown(b.page)).length + (await shown(second)).length).toBe(1);
  });

  test("AC-52 · a focused second tab keeps the background tab quiet", async ({ browser }) => {
    const { a, b, channel } = await pair(browser, { recorder: true, permission: "granted" });
    await b.page.goto(`/w/${WORKSPACE}`);
    await b.page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    const second = await b.context.newPage();
    await second.goto(`/w/${WORKSPACE}`);
    await ready(b.page);
    await ready(second);
    await focusTab(b.page, false);
    await focusTab(second, true); // the person is looking at this one
    await postMessage(a.page, channel.id, `${mention(b.user)} looking ${stamp()}`);
    await b.page.waitForTimeout(2_500);
    expect((await shown(b.page)).length + (await shown(second)).length).toBe(0);
  });

  test("AC-52 · the notification prompt and switch have no serious accessibility violations at 360 and 1280 px", async ({
    browser,
  }) => {
    const { page } = await person(browser, "cat", { recorder: true, permission: "granted" });
    await page.goto(`/w/${WORKSPACE}`);
    await expect(page.getByRole("region", { name: "Notifications" })).toBeVisible();
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoSeriousA11yViolations(page);
    }
    await page
      .getByRole("region", { name: "Notifications" })
      .getByRole("button", { name: "Turn on" })
      .click();
    await page.goto(activityPath);
    await expect(page.getByRole("switch", { name: /Notify me/ })).toBeChecked();
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoSeriousA11yViolations(page);
    }
  });
});
