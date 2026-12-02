import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signInAs } from "./support/join-requests";
import { api, call, channelPath, pair, postMessage, WORKSPACE } from "./support/notifications";
import { live, messages, row, stamp } from "./support/polish";
import { seedHistory } from "./support/search";

// Slice 20 · visual polish (docs/plans/slice-20.md §4; AC-95 to AC-102). Each test makes its own
// people and channel. The pure rules (relative time, emoji-only detection, jump state, toast queue,
// token mapping and injection) are unit-tested; these check them on the page, by keyboard, at 360
// and 1280 px, and with and without reduced motion (the config defaults to reduced motion).

const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-toast]", { hasText: text });
const scrollList = (page: Page, to: "top" | "bottom") =>
  messages(page).evaluate((el, where) => {
    el.scrollTop = where === "top" ? 0 : el.scrollHeight;
    el.dispatchEvent(new Event("scroll"));
  }, to);

test.describe("visual polish @smoke", () => {
  test('AC-95 c7 · the reply summary shows repliers, the count and "Last reply", live, also under a deleted parent', async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { width: 360 });
    const parentText = `parent ${stamp()}`;
    const parent = await postMessage(a.page, channel.id, parentText);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    await postMessage(a.page, channel.id, `first reply ${stamp()}`, parent.id);
    const summary = row(b.page, parentText).locator("[data-reply-summary]");
    await expect(summary).toContainText("1 reply");
    await expect(summary).toContainText("Last reply just now");
    await expect(summary.locator("[data-repliers] [data-avatar]")).toHaveCount(1);

    await postMessage(b.page, channel.id, `second reply ${stamp()}`, parent.id);
    await expect(summary).toContainText("2 replies");
    await expect(summary.locator("[data-repliers] [data-avatar]")).toHaveCount(2);
    await expectNoSeriousA11yViolations(b.page);

    // AC-36: the parent goes; the placeholder keeps the summary.
    expect((await call(a.page, "DELETE", `/api/messages/${parent.id}`)).status()).toBe(204);
    const placeholder = messages(b.page).locator(`[data-message-id="${parent.id}"]`);
    await expect(placeholder).toContainText("This message was deleted.");
    const kept = placeholder.locator("[data-reply-summary]");
    await expect(kept).toContainText("2 replies");
    // The whole row is one button that opens the thread, by keyboard too.
    await kept.focus();
    await b.page.keyboard.press("Enter");
    await expect(b.page.getByRole("complementary", { name: "Thread" })).toBeVisible();
  });

  test("AC-96 c9 · a message of only emoji shows large; text with emoji stays normal", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const mixed = `ok 🎉 ${stamp()}`;
    await postMessage(a.page, channel.id, "🎉🚀👍🏽");
    await postMessage(a.page, channel.id, mixed);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    const big = messages(b.page).locator("[data-big-emoji] .emoji-big");
    await expect(big).toHaveText("🎉🚀👍🏽");
    await expect(big).toHaveCSS("font-size", "32px");
    await expect(row(b.page, mixed).locator("[data-big-emoji]")).toHaveCount(0);
    await expect(row(b.page, mixed).locator("p").first()).toHaveCSS("font-size", "15px");
  });

  test('AC-97 c8 · "Jump to recent", "N new messages" and the unread bar work by keyboard and are announced', async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    seedHistory(channel.id, a.user.id, 60, { at: 1, body: `oldest ${stamp()}` });
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    // Opened at the first unread with more to load: the jump button is there from the start.
    const jump = b.page.locator("[data-jump-to-recent]");
    await expect(jump).toHaveText("Jump to recent");
    await jump.focus();
    await b.page.keyboard.press("Enter");
    await expect(row(b.page, "filler message 60")).toBeVisible();
    await expect(jump).toHaveCount(0);

    // Scrolled more than a screen up: it's back; a new message from someone else is counted.
    await scrollList(b.page, "top");
    await expect(jump).toHaveText("Jump to recent");
    await postMessage(a.page, channel.id, `fresh ${stamp()}`);
    await expect(jump).toHaveText("1 new message");
    await expect(b.page.getByRole("status").filter({ hasText: "1 new message" })).toBeAttached();

    // The "New messages" line is above the visible part: the bar says how many since when.
    await scrollList(b.page, "bottom");
    const bar = b.page.locator("[data-unread-bar]");
    await expect(bar).toContainText(/new messages since \d{1,2}:\d{2}/);
    await expect(
      b.page.getByRole("status").filter({ hasText: /new messages since/ }),
    ).toBeAttached();
    await bar.getByRole("button", { name: "Jump" }).focus();
    await b.page.keyboard.press("Enter");
    await expect(messages(b.page).locator("[data-new-messages]")).toBeInViewport();
    await expect(bar).toHaveCount(0);

    await scrollList(b.page, "bottom");
    await expect(bar).toBeVisible();
    await expectNoSeriousA11yViolations(b.page);
    await bar.getByRole("button", { name: "Mark as read" }).focus();
    await b.page.keyboard.press("Enter");
    await expect(bar).toHaveCount(0);
  });

  test("AC-98 c6 · a channel's intro names its creator and offers Add people and Edit topic; a DM's names the people", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { width: 360 });
    await postMessage(a.page, channel.id, `hello ${stamp()}`);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    const intro = b.page.locator("[data-conversation-intro]");
    await expect(intro.locator("[data-intro-title]")).toHaveText(
      `Private channel. This is the very beginning of #${channel.name}`,
    );
    await expect(intro).toContainText(`Created by ${a.user.name} on`);
    await expectNoSeriousA11yViolations(b.page);
    await intro.getByRole("button", { name: "Edit topic" }).click();
    const details = b.page.getByRole("dialog");
    await expect(details.getByRole("tab", { name: /Settings/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await b.page.keyboard.press("Escape");
    await expect(intro.getByRole("button", { name: "Add people" })).toBeVisible();

    const dm = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, { userIds: [b.user.id] });
    const { id } = (await dm.json()) as { id: string };
    await a.page.goto(channelPath(id));
    const dmIntro = a.page.locator("[data-conversation-intro]");
    await expect(dmIntro.locator("[data-intro-title]")).toHaveText(
      `This is the very beginning of your conversation with ${b.user.name}`,
    );
    await expect(dmIntro.getByRole("button")).toHaveCount(0);
  });

  test("AC-99 c7 · a hover card on a name: after a delay with the mouse, at once by keyboard, Esc closes; a tap opens the profile card", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const text = `hover me ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    const name = row(b.page, text).getByRole("button", { name: a.user.name });
    const card = b.page.locator(`[data-hover-card="${a.user.id}"]`);
    await name.hover();
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Message" })).toBeVisible();
    await expect(card.getByRole("button", { name: "View profile" })).toBeVisible();
    await expect(card).toContainText(a.user.name);
    await expectNoSeriousA11yViolations(b.page);
    await b.page.mouse.move(0, 0);
    await expect(card).toHaveCount(0);

    // Keyboard: focusing the name shows it; Tab goes into it; Esc closes it and returns focus.
    await name.focus();
    await b.page.keyboard.press("Shift+Tab");
    await b.page.keyboard.press("Tab");
    await expect(name).toBeFocused();
    await expect(card).toBeVisible();
    await b.page.keyboard.press("Tab");
    await expect(card.getByRole("button", { name: "Message" })).toBeFocused();
    await b.page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(name).toBeFocused();

    // Touch at 360 px: a tap opens the profile card (SCR-17), not the hover card.
    const touch = await browser.newContext({
      viewport: { width: 360, height: 800 },
      hasTouch: true,
    });
    const phone = await touch.newPage();
    await signInAs(phone, b.user.email);
    await phone.goto(channelPath(channel.id));
    await row(phone, text).getByRole("button", { name: a.user.name }).tap();
    await expect(phone.getByRole("dialog", { name: a.user.name })).toBeVisible();
    await expect(phone.locator("[data-hover-card]")).toHaveCount(0);
  });

  test("AC-100 c6 · toasts: Saved with Undo, Code copied, announced politely, gone after 5 s but not while hovered", async ({
    browser,
  }) => {
    test.setTimeout(90_000); // it waits out a paused toast on purpose
    const { a, b, channel } = await pair(browser);
    const text = `keep me ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await postMessage(a.page, channel.id, "```ts\nconst answer = 42;\n```");
    await b.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    const message = row(b.page, text);
    await message.hover();
    await message.getByRole("button", { name: "Save message" }).click();
    await expect(toast(b.page, "Saved")).toBeVisible();
    await expect(b.page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeAttached();
    await expectNoSeriousA11yViolations(b.page);
    // Undo by keyboard puts it back.
    await toast(b.page, "Saved").getByRole("button", { name: "Undo" }).focus();
    await b.page.keyboard.press("Enter");
    await message.hover();
    await expect(message.getByRole("button", { name: "Save message" })).toBeVisible();

    // By keyboard too: the Copy button is a plain button in the tab order.
    await b.page.getByRole("button", { name: "Copy code (TypeScript)" }).focus();
    await b.page.keyboard.press("Enter");
    const copied = toast(b.page, "Code copied");
    await expect(copied).toBeVisible();
    expect(await b.page.evaluate(() => navigator.clipboard.readText())).toBe("const answer = 42;");
    // Hovered, it stays past 5 s; left alone, it goes.
    await copied.hover();
    await b.page.waitForTimeout(6_000);
    await expect(copied).toBeVisible();
    await b.page.mouse.move(0, 0);
    await expect(copied).toHaveCount(0, { timeout: 7_000 });
  });

  test("AC-101 c4 · skeletons while a view loads; transitions from the tokens, none with reduced motion", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser);
    const text = `motion ${stamp()}`;
    const parent = await postMessage(a.page, channel.id, text);
    await postMessage(a.page, channel.id, `reply ${stamp()}`, parent.id);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    // A slow server: the Activity view shows its list-shaped skeleton until the page arrives.
    await b.page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await b.page
      .getByRole("navigation", { name: "Channels" })
      .first()
      .getByRole("link", { name: /^Activity/ })
      .click();
    const skeleton = b.page.locator('[data-skeleton="activity"]');
    await expect(skeleton).toBeVisible();
    await expect(skeleton).toHaveAttribute("aria-busy", "true");
    // The config runs with reduced motion: the skeleton doesn't pulse.
    await expect(skeleton.locator(".skeleton").first()).toHaveCSS("animation-name", "none");
    await expect(skeleton).toHaveCount(0, { timeout: 15_000 });
    await b.page.unroute(/_rsc=/);

    // With motion allowed, the thread panel slides in over 180 ms; reduced, it doesn't move.
    await b.page.emulateMedia({ reducedMotion: "no-preference" });
    await b.page.goto(`${channelPath(channel.id)}?thread=${parent.id}`);
    const panel = b.page.locator("[data-thread-panel]");
    await expect(panel).toHaveCSS("animation-name", "ts-panel-in");
    await expect(panel).toHaveCSS("animation-duration", "0.18s");
    await b.page.emulateMedia({ reducedMotion: "reduce" });
    await expect(panel).toHaveCSS("animation-name", "none");
    await expectNoSeriousA11yViolations(b.page);
  });

  test("AC-102 c11 · a fenced block is highlighted from tokens, labelled, and markup in it stays text", async ({
    browser,
  }) => {
    const { a, b, channel } = await pair(browser, { width: 360 });
    await postMessage(a.page, channel.id, '```ts\nconst greeting: string = "hi"; // say it\n```');
    await postMessage(
      a.page,
      channel.id,
      '```html\n<script>window.__pwned = 1</script>\n<img src=x onerror="window.__pwned = 2">\n```',
    );
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    const ts = messages(b.page).locator('[data-code-block][data-language="typescript"]');
    await expect(ts).toHaveAttribute("data-highlighted", "true");
    await expect(ts).toContainText("TypeScript");
    await expect(ts.locator(".text-code-keyword", { hasText: "const" })).toBeVisible();
    await expect(ts.locator(".text-code-string")).toContainText('"hi"');
    await expect(ts.locator(".text-code-comment")).toContainText("// say it");

    const html = messages(b.page).locator('[data-code-block][data-language="html"]');
    await expect(html).toHaveAttribute("data-highlighted", "true");
    await expect(html).toContainText("<script>window.__pwned = 1</script>");
    await expect(html.locator("script, img")).toHaveCount(0);
    expect(await b.page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
    await expectNoSeriousA11yViolations(b.page);

    // Dark theme: the code colours are still AA on the block (axe, on the blocks only).
    await b.page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    const dark = await new AxeBuilder({ page: b.page })
      .include("[data-code-block]")
      .withRules(["color-contrast"])
      .analyze();
    expect(dark.violations).toEqual([]);
  });
});
