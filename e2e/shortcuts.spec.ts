import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  addMember,
  channelPath,
  composer,
  live,
  messages,
  postMessage,
  PRIYA,
  privateChannel,
  row,
  seedPage,
  sidebar,
  sidebarLink,
  stamp,
  userWithChannels,
} from "./support/polish";

// Slice 8 · keyboard shortcuts (docs/plans/slice-8.md §3.4; AC-63). Single keys never fire while
// typing; modified ones work anywhere.

const listDialog = (page: Page) => page.getByRole("dialog", { name: "Keyboard shortcuts" });
const switcher = (page: Page) => page.getByRole("dialog", { name: "Quick switcher" });

test.describe("shortcuts @smoke", () => {
  test("AC-63 · ? lists every shortcut, Esc closes it, and typing ? in the composer doesn't open it", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 1);
    const [one] = channels;
    await page.goto(channelPath(one.id));
    await live(page);

    await composer(page, one.name).fill("what");
    await composer(page, one.name).press("?");
    await expect(composer(page, one.name)).toHaveValue("what?");
    await expect(listDialog(page)).toBeHidden();

    await messages(page).click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("?");
    await expect(listDialog(page)).toBeVisible();
    for (const text of [
      "Open the quick switcher",
      "Open Settings",
      "Edit your last message",
      "Mark the conversation as read",
      "Move between sidebar items",
      "Show this list",
    ])
      await expect(listDialog(page)).toContainText(text);
    await page.keyboard.press("Escape");
    await expect(listDialog(page)).toBeHidden();
  });

  test("AC-63 · Ctrl/⌘+K opens the switcher; typing filters; Enter opens the channel", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 2);
    const [one, two] = channels;
    await page.goto(channelPath(one.id));
    await live(page);

    // From inside the composer too.
    await composer(page, one.name).focus();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(switcher(page)).toBeVisible();
    const input = switcher(page).getByRole("combobox", {
      name: "Go to a channel, conversation or person",
    });
    await expect(input).toBeFocused();
    // The caller's own channels are listed (and only theirs: AC-07).
    await expect(switcher(page).getByRole("option", { name: new RegExp(two.name) })).toBeVisible();

    await input.fill(two.name);
    await expect(
      switcher(page).getByRole("option", { name: new RegExp(`^${two.name}`) }),
    ).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`${two.id}$`));
    await expect(switcher(page)).toBeHidden();

    // Esc closes it without going anywhere; arrows move the selection.
    await page.keyboard.press("ControlOrMeta+k");
    await expect(switcher(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(switcher(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${two.id}$`));

    // Ctrl/⌘+K again opens it again, and an unknown name has an empty state.
    await page.keyboard.press("ControlOrMeta+k");
    await switcher(page).getByRole("combobox").fill("zzzz-no-such-channel");
    await expect(switcher(page)).toContainText("No matches");
  });

  test("AC-63 · the switcher doesn't offer a private channel the caller isn't in (AC-07)", async ({
    browser,
  }) => {
    const priya = await seedPage(browser, "priya@acme.test");
    await priya.goto(channelPath("c0000000-0000-4000-8000-000000000001"));
    await live(priya);
    await priya.keyboard.press("ControlOrMeta+k");
    await expect(switcher(priya)).toBeVisible();
    await switcher(priya).getByRole("combobox").fill("finance");
    await expect(switcher(priya)).toContainText("No matches");
    await switcher(priya).getByRole("combobox").fill("general");
    await expect(switcher(priya).getByRole("option", { name: /^general/ })).toBeVisible();
  });

  test("AC-63 · ↑ in an empty composer edits your last message; elsewhere it does nothing", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 1);
    const [one] = channels;
    const first = `first ${stamp()}`;
    const last = `last ${stamp()}`;
    await postMessage(page, one.id, first);
    await postMessage(page, one.id, last);
    await page.goto(channelPath(one.id));
    await live(page);

    // With text typed, ↑ is just the caret.
    await composer(page, one.name).fill("typing");
    await composer(page, one.name).press("ArrowUp");
    await expect(page.getByRole("textbox", { name: "Edit message" })).toHaveCount(0);
    await composer(page, one.name).fill("");

    await composer(page, one.name).press("ArrowUp");
    const editor = page.getByRole("textbox", { name: "Edit message" });
    await expect(editor).toHaveValue(last);
    await expect(editor).toBeFocused();
    await editor.fill(`${last} fixed`);
    await editor.press("Enter");
    await expect(row(page, `${last} fixed`)).toContainText("(edited)");
    await expect(row(page, first)).not.toContainText("(edited)");
  });

  test("AC-63 · ↑ in an empty composer with no message of yours does nothing", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 1);
    const [one] = channels;
    await page.goto(channelPath(one.id));
    await live(page);
    await composer(page, one.name).press("ArrowUp");
    await expect(page.getByRole("textbox", { name: "Edit message" })).toHaveCount(0);
    await expect(composer(page, one.name)).toBeFocused();
  });

  test("AC-63 · ↑ in an empty thread composer edits your newest reply", async ({ browser }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 1);
    const [one] = channels;
    const parent = await postMessage(page, one.id, `parent ${stamp()}`);
    const reply = `reply ${stamp()}`;
    await postMessage(page, one.id, reply, parent.id);
    await page.goto(`${channelPath(one.id)}?thread=${parent.id}`);
    const thread = page.getByRole("complementary", { name: "Thread" });
    await expect(thread.getByText(reply)).toBeVisible();
    await thread.getByLabel("Reply").press("ArrowUp");
    await expect(thread.getByRole("textbox", { name: "Edit message" })).toHaveValue(reply);
  });

  test("AC-63 · Esc marks the conversation read in every tab", async ({ browser }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    await addMember(vikram, channel.id, PRIYA);
    const priya = await seedPage(browser, "priya@acme.test");
    await priya.goto(channelPath(channel.id));
    await live(priya);
    // A tab in the background doesn't count as reading: messages arriving now stay unread.
    await priya.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        get: () => "hidden",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const body = `unread ${stamp()}`;
    await postMessage(vikram, channel.id, body);
    await expect(row(priya, body)).toBeVisible();
    const link = sidebarLink(priya, channel.name);
    await expect(link).toHaveAttribute("data-unread", "true");

    await priya.keyboard.press("Escape");
    await expect(link).not.toHaveAttribute("data-unread", "true");
    await expect(priya.getByRole("status").filter({ hasText: "Marked as read" })).toBeVisible();
  });

  test("AC-63 · Esc still closes a dialog first, and only marks read when nothing else used it", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 1);
    const [one] = channels;
    await page.goto(channelPath(one.id));
    await live(page);
    await page.keyboard.press("?");
    await expect(listDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(listDialog(page)).toBeHidden();
    await expect(page.getByRole("status").filter({ hasText: "Marked as read" })).toHaveCount(0);
  });

  test("AC-63 · Alt+↑ and Alt+↓ move focus between sidebar items, wrapping at the ends", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Keys", 2);
    const [one] = channels;
    await page.goto(channelPath(one.id));
    await live(page);
    const items = sidebar(page).locator("a");
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(3); // two channels and "Browse channels"

    // From the composer, Alt+↓ goes to the item after the current channel.
    await composer(page, one.name).focus();
    const current = await items.evaluateAll((links) =>
      links.findIndex((link) => link.getAttribute("aria-current") === "page"),
    );
    expect(current).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(items.nth((current + 1) % count)).toBeFocused();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(items.nth(current)).toBeFocused();

    // Wrap-around at both ends.
    await items.first().focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(items.nth(count - 1)).toBeFocused();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(items.first()).toBeFocused();

    // Enter opens the focused item.
    await items.nth(current).focus();
    await page.keyboard.press("Alt+ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(new RegExp(`${one.id}$`));
  });
});

test.describe("shortcuts accessibility @smoke", () => {
  for (const width of [360, 1280]) {
    test(`AC-63 · the shortcuts list and the switcher pass axe at ${width} px`, async ({
      browser,
    }) => {
      const priya = await seedPage(browser, "priya@acme.test", width);
      await priya.goto(channelPath("c0000000-0000-4000-8000-000000000001"));
      await live(priya);
      await priya.keyboard.press("?");
      await expect(listDialog(priya)).toBeVisible();
      await expectNoSeriousA11yViolations(priya);
      await priya.keyboard.press("Escape");

      await priya.keyboard.press("ControlOrMeta+k");
      await expect(switcher(priya)).toBeVisible();
      await expectNoSeriousA11yViolations(priya);
    });
  }
});
