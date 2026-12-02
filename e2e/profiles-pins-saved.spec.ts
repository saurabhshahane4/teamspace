import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  api,
  channelPath,
  pair,
  person,
  postMessage,
  ready,
  WORKSPACE,
} from "./support/notifications";
import { live, messages, row, sidebarLink, stamp } from "./support/polish";
import { privateChannel, signInAs } from "./support/join-requests";
import { createUser, sql, sqlValue } from "./support/users";
import { chooseMessageAction } from "./support/message-actions";

// Slice 13 · profiles, status, pins, saved items and topics (docs/plans/slice-13.md §3.4; AC-58 to
// AC-61, AC-64). Each test makes its own people and channel: statuses, pins and saved items are
// per person, and the posting rate limit is shared across workers.

const menuButton = (page: Page) => page.getByRole("button", { name: /^Profile and status/ });
const profileMenu = (page: Page) => page.getByRole("dialog", { name: "Profile" });
const card = (page: Page, name: string) => page.getByRole("dialog", { name });
const statusMark = (scope: ReturnType<Page["locator"]> | Page, text: string) =>
  scope.getByRole("img", { name: `Status: ${text}` });

/** Opens the header avatar's profile dialog (SCR-10). */
async function openMenu(page: Page) {
  await menuButton(page).click();
  const dialog = profileMenu(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** SCR-10 · sets a status through the picker (AC-58). */
async function setStatus(page: Page, emoji: string, text: string, clear: string) {
  const dialog = await openMenu(page);
  const group = dialog.getByRole("group", { name: "Status message" });
  await group.getByRole("button", { name: "Choose emoji" }).click();
  await group.getByRole("button", { name: emoji, exact: true }).click();
  await group.getByLabel("What's your status?").fill(text);
  await group.getByRole("button", { name: clear, exact: true }).click();
  await group.getByRole("button", { name: "Save status" }).click();
  await expect(group.getByText(/^Your status:/)).toBeVisible();
  return dialog;
}

/** The pinned-messages button of the conversation header (AC-60). */
const pinsButton = (page: Page) => page.getByRole("button", { name: /^Pins/ });

async function messageActions(page: Page, text: string) {
  await row(page, text).hover();
  return row(page, text);
}

test.describe("status and profile @smoke", () => {
  test("AC-58 · a status set in SCR-10 shows beside the name in messages, the members list and the profile card of a second browser, live, and clears when cleared", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    await b.page.goto(channelPath(channel.id));
    await live(a.page);
    await live(b.page);
    await ready(b.page);
    const text = `from ana ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await expect(row(b.page, text)).toBeVisible();
    await expect(statusMark(row(b.page, text), "On holiday")).toHaveCount(0);

    const dialog = await setStatus(a.page, "🌴", "On holiday", "1 hour");
    await expect(dialog.getByText(/clears/)).toBeVisible();
    // Live for the other browser, with no reload.
    await expect(statusMark(row(b.page, text), "On holiday")).toBeVisible({ timeout: 5_000 });
    // Also in a's own view and in the members list.
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(statusMark(row(a.page, text), "On holiday")).toBeVisible();
    await b.page.getByRole("button", { name: "2 members" }).click();
    const members = b.page
      .getByRole("dialog")
      .filter({ has: b.page.getByRole("list", { name: "Members" }) });
    await expect(
      statusMark(members.getByRole("list", { name: "Members" }), "On holiday"),
    ).toBeVisible();
    await members.getByRole("button", { name: "Close" }).click();

    // On the profile card, with its text and when it clears.
    await row(b.page, text).getByRole("button", { name: a.user.name }).click();
    const profile = card(b.page, a.user.name);
    await expect(profile.getByText("On holiday")).toBeVisible();
    await expect(profile.getByText(/clears/)).toBeVisible();
    await profile.getByRole("button", { name: "Close" }).click();

    // Clearing it clears it for the other browser too.
    const again = await openMenu(a.page);
    await again.getByRole("button", { name: "Clear status" }).click();
    await expect(statusMark(row(b.page, text), "On holiday")).toHaveCount(0, { timeout: 5_000 });
    await expect(statusMark(row(a.page, text), "On holiday")).toHaveCount(0);
  });

  test("AC-58 · the status is hidden when its time comes, without a reload", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await ready(b.page);
    const text = `short ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await setStatus(a.page, "☕", "Coffee", "30 minutes");
    await expect(statusMark(row(b.page, text), "Coffee")).toBeVisible({ timeout: 5_000 });
    // Move its end to a few seconds from now (the database holds the clock).
    sql(
      `update public.user_status set clear_at = now() + interval '4 seconds' where user_id = '${a.user.id}'`,
    );
    await expect(statusMark(row(b.page, text), "Coffee")).toHaveCount(0, { timeout: 15_000 });
  });

  test("AC-59 · the profile card shows title, time zone and the person's current local time; Message opens the direct message; the card is keyboard operable", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    await live(a.page);
    // Ana saves her title and a time zone far from anyone's.
    const dialog = await openMenu(a.page);
    const about = dialog.getByRole("group", { name: "About you" });
    await about.getByLabel("Title").fill("Staff engineer");
    await about.getByLabel("Time zone").fill("Pacific/Auckland");
    await about.getByRole("button", { name: "Save profile" }).click();
    await expect(about.getByText("Saved")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();

    const text = `profile ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    // Keyboard: focus the name, Enter opens the card, Esc closes it and focus comes back.
    const opener = row(b.page, text).getByRole("button", { name: a.user.name });
    await opener.focus();
    await b.page.keyboard.press("Enter");
    const profile = card(b.page, a.user.name);
    await expect(profile).toBeVisible();
    await expect(profile.getByText("Staff engineer")).toBeVisible();
    await expect(profile.getByText("Pacific/Auckland")).toBeVisible();
    // The local time matches the zone, as the browser writes it.
    const expected = await b.page.evaluate(() =>
      new Intl.DateTimeFormat(undefined, {
        timeStyle: "short",
        timeZone: "Pacific/Auckland",
      })
        .format(new Date())
        .replace(/[\u202f\u00a0]/g, " "),
    );
    const shown = (await profile.locator("[data-local-time]").innerText()).trim();
    const second = await b.page.evaluate(() =>
      new Intl.DateTimeFormat(undefined, {
        timeStyle: "short",
        timeZone: "Pacific/Auckland",
      })
        .format(new Date())
        .replace(/[\u202f\u00a0]/g, " "),
    );
    expect([expected, second]).toContain(shown);
    await b.page.keyboard.press("Escape");
    await expect(profile).toBeHidden();
    await expect(opener).toBeFocused();

    // Message starts the one-to-one with her.
    await opener.click();
    await profile.getByRole("button", { name: "Message", exact: true }).click();
    await expect(b.page.getByRole("heading", { level: 1 })).toHaveText(a.user.name);
    // Not offered on one's own card.
    await a.page.reload();
    await row(a.page, text).getByRole("button", { name: a.user.name }).click();
    await expect(
      card(a.page, a.user.name).getByRole("button", { name: "Message", exact: true }),
    ).toHaveCount(0);
  });

  test("AC-59 · the browser's time zone is saved once for a person who has none, and a person without one reads 'Time zone not set'", async ({
    browser,
  }) => {
    const user = createUser("tzone", WORKSPACE);
    const context = await browser.newContext({ timezoneId: "Asia/Tokyo" });
    const page = await context.newPage();
    await signInAs(page, user.email);
    await expect
      .poll(() => sqlValue(`select time_zone from public.profile where id = '${user.id}'`), {
        timeout: 10_000,
      })
      .toBe("Asia/Tokyo");
    // Someone whose zone is unset.
    const other = await person(browser, "notz");
    const viewer = await person(browser, "viewer");
    const channel = await privateChannel(viewer.page);
    await api(viewer.page, `/api/channels/${channel.id}/members`, { userId: other.user.id });
    const text = `hello ${stamp()}`;
    await viewer.page.goto(channelPath(channel.id));
    await postMessage(other.page, channel.id, text);
    await expect(row(viewer.page, text)).toBeVisible();
    // Their browser saved its zone when it loaded; take it away again.
    sql(`update public.profile set time_zone = null where id = '${other.user.id}'`);
    await row(viewer.page, text).getByRole("button", { name: other.user.name }).click();
    await expect(card(viewer.page, other.user.name).getByText("Time zone not set")).toBeVisible();
  });
});

test.describe("pins @smoke", () => {
  test("AC-60 · pinning shows a count in the header for a second browser, live; the list opens and unpinning from it updates both; deleting a pinned message drops it", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    await b.page.goto(channelPath(channel.id));
    await live(a.page);
    await live(b.page);
    const first = `pin me ${stamp()}`;
    const second = `and me ${stamp()}`;
    await postMessage(a.page, channel.id, first);
    await postMessage(a.page, channel.id, second);
    await expect(row(b.page, second)).toBeVisible();

    await chooseMessageAction(row(a.page, first), "Pin message");
    await expect(pinsButton(a.page)).toHaveAccessibleName(/1 pinned message/);
    await expect(pinsButton(b.page)).toHaveAccessibleName(/1 pinned message/, { timeout: 5_000 });
    await expect(row(b.page, first).getByText("Pinned")).toBeAttached();

    // The other member pins a second one; the list shows both, newest pin first.
    await chooseMessageAction(row(b.page, second), "Pin message");
    await expect(pinsButton(a.page)).toHaveAccessibleName(/2 pinned messages/, { timeout: 5_000 });
    await pinsButton(a.page).click();
    const list = a.page.getByRole("dialog", { name: "Pinned messages" });
    await expect(
      list.getByRole("list", { name: "Pinned messages" }).getByRole("listitem"),
    ).toHaveCount(2);
    await expect(list.getByRole("listitem").first()).toContainText(second);
    await expect(list.getByRole("listitem").last()).toContainText(first);

    // Unpin from the list; b's header follows.
    await list
      .getByRole("listitem")
      .filter({ hasText: second })
      .getByRole("button", { name: "Unpin" })
      .click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(pinsButton(b.page)).toHaveAccessibleName(/1 pinned message/, { timeout: 5_000 });
    await list.getByRole("button", { name: "Close" }).click();

    // Deleting a pinned message removes its pin.
    await chooseMessageAction(row(a.page, first), "Delete message");
    await a.page
      .getByRole("dialog", { name: "Delete message?" })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(pinsButton(b.page)).toHaveAccessibleName("Pins", { timeout: 5_000 });
    await expect(pinsButton(a.page)).toHaveAccessibleName("Pins");
  });

  test("AC-60 · 'Go to message' in the list opens the channel at the pinned message", async ({
    browser,
  }) => {
    const { a, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    await live(a.page);
    const text = `go there ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await chooseMessageAction(row(a.page, text), "Pin message");
    await pinsButton(a.page).click();
    await a.page
      .getByRole("dialog", { name: "Pinned messages" })
      .getByRole("link", { name: "Go to message" })
      .click();
    await expect(a.page).toHaveURL(new RegExp(`${channel.id}\\?at=`));
    await expect(row(a.page, text)).toBeVisible();
  });
});

test.describe("saved items @smoke", () => {
  test("AC-61 · saving adds it to the private Saved list, jumping opens the message, and removing empties the list", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    const text = `save me ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await expect(row(b.page, text)).toBeVisible();
    await (
      await messageActions(b.page, text)
    )
      .getByRole("button", { name: "Save message" })
      .click();
    await expect(
      row(b.page, text).getByRole("button", { name: "Remove from saved" }),
    ).toBeVisible();

    await b.page
      .getByRole("navigation", { name: "Channels" })
      .first()
      .getByRole("link", { name: "Saved" })
      .click();
    await expect(b.page.getByRole("heading", { level: 1, name: "Saved" })).toBeVisible();
    const item = b.page.locator("[data-saved-item]", { hasText: text });
    await expect(item).toBeVisible();
    await expect(item).toContainText(a.user.name);
    // Ana's own Saved list is empty: it is private to b.
    await a.page
      .getByRole("navigation", { name: "Channels" })
      .first()
      .getByRole("link", { name: "Saved" })
      .click();
    await expect(a.page.getByText("Nothing saved yet.")).toBeVisible();

    await item.getByRole("link", { name: /Go to message/ }).click();
    await expect(b.page).toHaveURL(new RegExp(`${channel.id}\\?at=`));
    await expect(row(b.page, text)).toBeVisible();

    await b.page
      .getByRole("navigation", { name: "Channels" })
      .first()
      .getByRole("link", { name: "Saved" })
      .click();
    await b.page
      .locator("[data-saved-item]", { hasText: text })
      .getByRole("button", { name: "Remove from saved" })
      .click();
    await expect(b.page.getByText("Nothing saved yet.")).toBeVisible();
  });

  test("AC-61 · a saved message vanishes from the list once its owner can no longer read the channel", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    await a.page.goto(channelPath(channel.id));
    const text = `private note ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await (
      await messageActions(b.page, text)
    )
      .getByRole("button", { name: "Save message" })
      .click();
    await expect(
      row(b.page, text).getByRole("button", { name: "Remove from saved" }),
    ).toBeVisible();

    await b.page
      .getByRole("navigation", { name: "Channels" })
      .first()
      .getByRole("link", { name: "Saved" })
      .click();
    await expect(b.page.locator("[data-saved-item]", { hasText: text })).toBeVisible();

    // Bob leaves the private channel from another page's API call; the open list re-reads and drops it.
    const left = await api(b.page, `/api/channels/${channel.id}/leave`);
    expect(left.status()).toBe(204);
    await expect(b.page.locator("[data-saved-item]", { hasText: text })).toHaveCount(0, {
      timeout: 8_000,
    });
    await expect(b.page.getByText("Nothing saved yet.")).toBeVisible();
    await b.page.reload();
    await expect(b.page.getByText("Nothing saved yet.")).toBeVisible();
  });
});

test.describe("topic system line @smoke", () => {
  test("AC-64 · editing the topic posts a system line and updates the header for a second browser, live; it counts as nothing unread and has no actions", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    // Bob watches the channel; a third page of his sits elsewhere to see the sidebar badge.
    await a.page.goto(channelPath(channel.id));
    await b.page.goto(channelPath(channel.id));
    await live(a.page);
    await live(b.page);

    await a.page.getByRole("button", { name: "2 members" }).click();
    const dialog = a.page
      .getByRole("dialog")
      .filter({ has: a.page.getByRole("tab", { name: "Settings" }) });
    await dialog.getByRole("tab", { name: "Settings" }).click();
    const topic = `Roadmap ${stamp()}`;
    await dialog.getByLabel("Topic").fill(topic);
    await dialog.getByRole("button", { name: "Save topic" }).click();
    await expect(dialog.getByText("Topic saved")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();

    const line = (page: Page) => page.locator("[data-system-line]");
    await expect(line(a.page)).toContainText(`${a.user.name} set the topic to “${topic}”`);
    await expect(line(b.page)).toContainText(`${a.user.name} set the topic to “${topic}”`, {
      timeout: 5_000,
    });
    await expect(b.page.locator("main header").getByText(topic)).toBeVisible();
    // No actions on it: not editable, deletable, reactable, pinnable or saveable.
    await line(b.page).hover();
    for (const name of [
      "Edit message",
      "Delete message",
      "Add reaction",
      "Pin message",
      "Save message",
      "Reply in thread",
      "More actions",
    ])
      await expect(line(b.page).getByRole("button", { name })).toHaveCount(0);
    await expect(line(a.page).getByRole("button", { name: "Delete message" })).toHaveCount(0);

    // Clearing it posts another line.
    await a.page.getByRole("button", { name: "2 members" }).click();
    const again = a.page
      .getByRole("dialog")
      .filter({ has: a.page.getByRole("tab", { name: "Settings" }) });
    await again.getByRole("tab", { name: "Settings" }).click();
    await again.getByLabel("Topic").fill("");
    await again.getByRole("button", { name: "Save topic" }).click();
    await expect(again.getByText("Topic saved")).toBeVisible();
    await expect(line(b.page).last()).toContainText(`${a.user.name} cleared the topic`, {
      timeout: 5_000,
    });
  });

  test("AC-64 · a topic change leaves no unread badge for someone who is elsewhere", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    // Bob opens a channel of his own so the first one is only a sidebar entry.
    const mine = await privateChannel(b.page);
    await b.page.goto(channelPath(mine.id));
    await live(b.page);
    await a.page.goto(channelPath(channel.id));
    await live(a.page);
    const topic = `Quiet ${stamp()}`;
    const response = await a.page.request.fetch(`/api/channels/${channel.id}`, {
      method: "PATCH",
      headers: { origin: new URL(a.page.url()).origin },
      data: { topic },
    });
    expect(response.status()).toBe(200);
    // Give the event time to arrive, then check the sidebar link of the first channel.
    await a.page.waitForTimeout(1500);
    await expect(sidebarLink(b.page, channel.name)).not.toHaveAttribute("data-unread", "true");
    await expect(sidebarLink(b.page, channel.name).locator("[data-unread-badge]")).toHaveCount(0);
    // A real message does.
    await postMessage(a.page, channel.id, `real ${stamp()}`);
    await expect(sidebarLink(b.page, channel.name)).toHaveAttribute("data-unread", "true", {
      timeout: 5_000,
    });
  });
});

for (const width of [360, 1280]) {
  test.describe(`accessibility at ${width}px @smoke`, () => {
    test(`AC-58 AC-59 AC-60 AC-61 AC-64 · no serious axe violations in the new states (${width} px)`, async ({
      browser,
    }) => {
      const { a, b, channel } = await pair(browser, { width });
      await a.page.goto(channelPath(channel.id));
      await live(a.page);
      const text = `axe ${stamp()}`;
      await postMessage(a.page, channel.id, text);
      await expect(row(a.page, text)).toBeVisible();
      await chooseMessageAction(row(a.page, text), "Pin message");
      // AC-80: below tablet, Save is in the "More actions" menu; from tablet up it is on the bar.
      if (width < 768) await chooseMessageAction(row(a.page, text), "Save message");
      else
        await (
          await messageActions(a.page, text)
        )
          .getByRole("button", { name: "Save message" })
          .click();
      await expect(messages(a.page)).toBeVisible();

      // The conversation with a pin, a save and a status mark.
      await setStatus(a.page, "🌴", "On holiday", "1 hour").then((d) =>
        d.getByRole("button", { name: "Close" }).click(),
      );
      await expectNoSeriousA11yViolations(a.page);

      // SCR-10 with the status and profile editors.
      const dialog = await openMenu(a.page);
      await expectNoSeriousA11yViolations(a.page);
      await dialog.getByRole("button", { name: "Close" }).click();

      // The pinned list.
      await pinsButton(a.page).click();
      await expect(a.page.getByRole("dialog", { name: "Pinned messages" })).toBeVisible();
      await expectNoSeriousA11yViolations(a.page);
      await a.page
        .getByRole("dialog", { name: "Pinned messages" })
        .getByRole("button", { name: "Close" })
        .click();

      // The profile card.
      await row(a.page, text).getByRole("button", { name: a.user.name }).click();
      await expect(card(a.page, a.user.name)).toBeVisible();
      await expectNoSeriousA11yViolations(a.page);
      await card(a.page, a.user.name).getByRole("button", { name: "Close" }).click();

      // A system line.
      await a.page.request.fetch(`/api/channels/${channel.id}`, {
        method: "PATCH",
        headers: { origin: new URL(a.page.url()).origin },
        data: { topic: "Axe topic" },
      });
      await expect(a.page.locator("[data-system-line]")).toBeVisible({ timeout: 5_000 });
      await expectNoSeriousA11yViolations(a.page);

      // The Saved page, with an item, and empty (Bob's).
      await a.page.goto(`/w/${WORKSPACE}/saved`);
      await expect(a.page.locator("[data-saved-item]")).toBeVisible();
      await expectNoSeriousA11yViolations(a.page);
      await b.page.goto(`/w/${WORKSPACE}/saved`);
      await expect(b.page.getByText("Nothing saved yet.")).toBeVisible();
      await expectNoSeriousA11yViolations(b.page);
    });
  });
}
