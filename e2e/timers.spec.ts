import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { chooseMessageAction } from "./support/message-actions";
import {
  channelPath,
  composer,
  live,
  postMessage,
  privateChannel,
  requesterPage,
  row,
  stamp,
  WORKSPACE,
} from "./support/polish";
import { sql } from "./support/users";

// Slice 19 · composer toolbar, emoji, scheduled messages and reminders (docs/plans/slice-19.md
// §3.4; AC-91 to AC-94, ADR-0025). Each test makes its own user and channel. The timer is run
// directly (`select public.run_timers()`), never waited for.

const scheduledPath = `/w/${WORKSPACE}/scheduled`;

test.describe("composer and timers @smoke", () => {
  test("AC-91 · the toolbar and its shortcuts work from the keyboard and write the formatting markup", async ({
    browser,
  }) => {
    const { page } = await requesterPage(browser, "Tool");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const box = composer(page, channel.name);
    const tag = `k${Date.now()}`;

    // Ctrl/⌘+B on a selection.
    await box.fill(`${tag} loud`);
    await box.press("End");
    for (let n = 0; n < 4; n++) await box.press("Shift+ArrowLeft");
    await box.press("ControlOrMeta+b");
    await expect(box).toHaveValue(`${tag} *loud*`);

    // The toolbar is one tab stop with arrows inside: End, then ← three times is "Bulleted list".
    await box.press("End");
    await box.press("Shift+Enter");
    await box.pressSequentially("item");
    const toolbar = page.getByRole("toolbar", { name: "Formatting" });
    await toolbar.getByRole("button", { name: "Bold" }).focus();
    await page.keyboard.press("End");
    await expect(toolbar.getByRole("button", { name: "Code block" })).toBeFocused();
    for (let n = 0; n < 3; n++) await page.keyboard.press("ArrowLeft");
    await expect(toolbar.getByRole("button", { name: "Bulleted list" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(box).toHaveValue(`${tag} *loud*\n- item`);
    await expectNoSeriousA11yViolations(page);

    await box.press("Enter");
    const message = row(page, tag);
    await expect(message.locator("strong")).toHaveText("loud");
    await expect(message.getByRole("listitem")).toHaveText("item");
  });

  test("AC-92 · typing :tad suggests 🎉 and Enter inserts it; the picker inserts by search", async ({
    browser,
  }) => {
    const { page } = await requesterPage(browser, "Emoji");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const box = composer(page, channel.name);

    await box.pressSequentially("party :tad");
    const suggestions = page.getByRole("listbox", { name: "Emoji suggestions" });
    await expect(suggestions.getByRole("option").first()).toContainText(":tada:");
    await expect(box).toHaveAttribute("aria-activedescendant", /emoji/);
    await box.press("Enter");
    await expect(box).toHaveValue("party 🎉");
    await expect(suggestions).toBeHidden();

    await page.getByRole("button", { name: "Insert emoji" }).click();
    const search = page.getByRole("combobox", { name: "Search emoji" });
    await expect(search).toBeFocused();
    await search.fill("taco");
    await expect(page.getByRole("option", { name: /taco/ }).first()).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await search.press("Enter");
    await expect(box).toHaveValue("party 🎉🌮");
  });

  test("AC-93 · schedule a message from the send menu, see it in Scheduled, send it now", async ({
    browser,
  }) => {
    const { page } = await requesterPage(browser, "Sched");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const box = composer(page, channel.name);
    const text = `later ${stamp()}`;
    await box.fill(text);

    const menuButton = page.getByRole("button", { name: "Schedule message" });
    await menuButton.focus();
    await page.keyboard.press("ArrowDown");
    const menu = page.getByRole("menu", { name: /Schedule message/ });
    await expect(menu.getByRole("menuitem", { name: /In 30 minutes/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: /Tomorrow at 9:00/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: /^Scheduled for/ })).toBeVisible();
    // AC-100: and a toast with its time.
    await expect(page.locator("[data-toast]", { hasText: "Message scheduled for" })).toBeVisible();
    await expect(box).toHaveValue("");
    await expect(row(page, text)).toHaveCount(0);

    await page.goto(scheduledPath);
    const item = page.locator("[data-scheduled-item]", { hasText: text });
    await expect(item).toContainText(`To #${channel.name}`);
    await expectNoSeriousA11yViolations(page);
    await item.getByRole("button", { name: "Send now" }).click();
    await expect(item).toHaveCount(0);

    await page.goto(channelPath(channel.id));
    await expect(row(page, text)).toBeVisible();
  });

  test("AC-93 · a due message posts when the timer runs; one whose author left shows Not sent", async ({
    browser,
  }) => {
    const { page, user } = await requesterPage(browser, "Due");
    const channel = await privateChannel(page);
    const text = `due ${stamp()}`;
    sql(`insert into public.scheduled_message (author_id, workspace_id, channel_id, body, request_id, send_at)
         values ('${user.id}', '${WORKSPACE}', '${channel.id}', '${text}', gen_random_uuid(), now() - interval '1 second');
         insert into public.scheduled_message (author_id, workspace_id, channel_id, body, request_id, send_at)
         values ('${user.id}', '${WORKSPACE}', '${channel.id}', '${text} gone', gen_random_uuid(), now() + interval '1 day');`);
    sql(`select public.run_timers();`);
    await page.goto(channelPath(channel.id));
    await expect(row(page, text).first()).toBeVisible();

    sql(`delete from public.channel_member where channel_id = '${channel.id}' and user_id = '${user.id}';
         update public.scheduled_message set send_at = now() - interval '1 second' where body = '${text} gone';
         select public.run_timers();`);
    await page.goto(scheduledPath);
    const failed = page.locator("[data-scheduled-item]", { hasText: `${text} gone` });
    await expect(failed).toContainText("Not sent: you can't post there any more.");
    await expect(failed.getByRole("button", { name: "Send now" })).toHaveCount(0);
  });

  test("AC-94 · Remind me on a message; when it fires it shows in Activity and opens the message", async ({
    browser,
  }) => {
    const { page, user } = await requesterPage(browser, "Remind");
    const channel = await privateChannel(page);
    const text = `remind ${stamp()}`;
    await postMessage(page, channel.id, text);
    await page.goto(channelPath(channel.id));
    await live(page);

    // Slice 16's More menu (AC-80) has the item; it opens the reminder dialog.
    const message = row(page, text);
    await chooseMessageAction(message, "Remind me about this");
    const dialog = page.getByRole("dialog", { name: "Remind me about this message" });
    await expect(dialog.getByRole("button", { name: /In 20 minutes/ })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await dialog.getByRole("button", { name: /In 20 minutes/ }).click();
    await expect(dialog).toHaveCount(0);
    // AC-100: the toast says so (politely) and offers Undo.
    await expect(page.locator("[data-toast]", { hasText: "Reminder set for" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Reminder set for" })).toBeAttached();

    await page.goto(scheduledPath);
    const pending = page.locator("[data-reminder-item]", { hasText: text });
    await expect(pending).toBeVisible();
    // The person's own topic is joined, so the timer's events reach this page.
    await expect(page.locator('[data-user-events="joined"]')).toBeAttached({ timeout: 15_000 });

    sql(`update public.reminder set remind_at = now() - interval '1 second' where user_id = '${user.id}';
         select public.run_timers();`);
    // Live: timers.changed re-reads the list, and the fired reminder leaves it without a reload.
    await expect(pending).toHaveCount(0, { timeout: 15_000 });
    await page.goto(`/w/${WORKSPACE}/activity`);
    const item = page.locator("[data-activity-item]", { hasText: text });
    await expect(item).toContainText("Reminder: a message from");
    await expect(item).toHaveAttribute("data-unread", "true");
    await item.click();
    await expect(page).toHaveURL(new RegExp(`/c/${channel.id}\\?at=`));
  });
});
