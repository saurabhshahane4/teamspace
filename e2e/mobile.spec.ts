import { expect, test, type Browser, type Page } from "@playwright/test";
import { THEMES, expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn } from "./support/auth";
import { api, signInAs } from "./support/join-requests";
import {
  appBar,
  backButton,
  goHome,
  home,
  longPress,
  menuButton,
  openActionSheet,
  openSidebar,
  tab,
  tabBar,
} from "./support/mobile";
import { mention, ready } from "./support/notifications";
import {
  addMember,
  channelPath,
  live,
  messages,
  postMessage,
  privateChannel,
  row,
  stamp,
  WORKSPACE,
} from "./support/polish";
import { createUser, sql } from "./support/users";

// Slice 21 · mobile and responsive on a phone (docs/plans/slice-21.md §5.4; AC-103 to AC-109), and
// Slice 22 · phone tabs and the sign-in screen (docs/plans/slice-22.md §5.4; AC-110 to AC-116).
// Runs in the `mobile` project only (Pixel 7: 412 px, touch, coarse pointer), in full on pull
// requests and on `main`. The pure rules (long-press timing and slop, the Enter rule, the sheet's
// items, the keyboard inset, which page is a tab, Back's target, the keyboard rule, the DMs count,
// preview and time) are unit-tested; these check them on the page.

test.skip(({ isMobile, viewport }) => !isMobile || (viewport?.width ?? 0) >= 768, "phone project");

/** A user made for the test, signed in on a phone-sized touch context of their own. */
async function phone(browser: Browser, prefix: string) {
  const user = createUser(prefix, WORKSPACE);
  // No viewport here: the project's device (size, touch, user agent) applies.
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, user.email);
  return { user, page };
}

/** Two people on phones in a private channel of the test's own; `a` made it. */
async function phonePair(browser: Browser) {
  const a = await phone(browser, "ana");
  const b = await phone(browser, "bob");
  const channel = await privateChannel(a.page);
  await addMember(a.page, channel.id, b.user.id);
  return { a, b, channel };
}

/** A direct message `from` starts with `to`; returns its id. */
async function startDm(from: Page, toUserId: string) {
  const started = await api(from, `/api/workspaces/${WORKSPACE}/dms`, {
    userIds: [toUserId],
  });
  expect(started.ok()).toBe(true);
  return ((await started.json()) as { id: string }).id;
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Message actions" });
const composerOf = (page: Page, name: string) => page.getByLabel(`Message #${name}`);
const tabPath = (name: "home" | "dms" | "activity" | "you") => `/w/${WORKSPACE}/${name}`;
const dmRow = (page: Page, name: string) => page.locator("[data-dm-row]", { hasText: name });
const tabMark = (page: Page, label: "DMs" | "Activity") =>
  tab(page, label).locator("[data-tab-mark]");

/** Every control a finger taps that is under 44 × 44 px (AC-108), as "tag name w×h". */
function smallTargets(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'button, a[href], [role="menuitem"], [role="option"], summary',
    );
    for (const element of controls) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue; // not shown
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.display === "inline") continue; // in a line of text (WCAG 2.5.8)
      if (element.closest(".sr-only, [aria-hidden=true], [inert]")) continue;
      let { width, height } = box;
      if (element.classList.contains("hit-area")) {
        const area = getComputedStyle(element, "::after");
        width = Math.max(width, parseFloat(area.width) || 0);
        height = Math.max(height, parseFloat(area.height) || 0);
      }
      if (width < 43.5 || height < 43.5) {
        const name = element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30);
        found.push(
          `${element.tagName.toLowerCase()} "${name}" ${Math.round(width)}×${Math.round(height)}`,
        );
      }
    }
    return found;
  });
}

test.describe("phone tabs", () => {
  test("AC-110 c5 AC-112 c5 · four tabs at the bottom; a pushed screen has Back to the tab it came from and no tab bar @smoke", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "tab");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);

    // A pushed screen: the app bar with Back and the page's title; no tab bar, no menu button.
    await expect(appBar(page)).toBeVisible();
    await expect(backButton(page)).toHaveAccessibleName("Back to Home");
    await expect(appBar(page).locator("[data-app-bar-title]")).toHaveText(`#${channel.name}`);
    await expect(tabBar(page)).toBeHidden();
    await expect(menuButton(page)).toBeHidden();

    // Back goes Home (nothing else was visited): a tab root, with the tab bar and no app bar.
    await backButton(page).click();
    await expect(page).toHaveURL(tabPath("home"));
    await expect(tabBar(page)).toBeVisible();
    await expect(appBar(page)).toBeHidden();
    await expect(tabBar(page).getByRole("link")).toHaveText(["Home", "DMs", "Activity", "You"]);
    await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
    const size = page.viewportSize()!;
    const bar = (await tabBar(page).boundingBox())!;
    expect(Math.round(bar.y + bar.height)).toBe(size.height);
    for (const label of ["Home", "DMs", "Activity", "You"] as const) {
      const box = (await tab(page, label).boundingBox())!;
      expect(box.height, label).toBeGreaterThanOrEqual(44);
      expect(box.width, label).toBeGreaterThanOrEqual(44);
    }

    // From the You tab, a pushed screen's Back returns to You.
    await tab(page, "You").click();
    await expect(page).toHaveURL(tabPath("you"));
    await expect(tab(page, "You")).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: "Saved items" }).click();
    await expect(page).toHaveURL(`/w/${WORKSPACE}/saved`);
    await expect(tabBar(page)).toBeHidden();
    await expect(backButton(page)).toHaveAccessibleName("Back to You");
    await backButton(page).click();
    await expect(page).toHaveURL(tabPath("you"));

    await tab(page, "DMs").click();
    await expect(page).toHaveURL(tabPath("dms"));
    await expect(tab(page, "DMs")).toHaveAttribute("aria-current", "page");
    await tab(page, "Activity").click();
    await expect(page).toHaveURL(tabPath("activity"));
    await expect(tab(page, "Activity")).toHaveAttribute("aria-current", "page");
  });

  test("AC-111 c2 · Home: the workspace header, catch-up tiles with marks, the person's lists with live counts and New message; a channel opens with Back to Home @smoke", async ({
    browser,
  }) => {
    const { a, b, channel } = await phonePair(browser);
    await postMessage(a.page, channel.id, `before ${stamp()}`);
    await b.page.goto(tabPath("home"));
    await ready(b.page);

    const header = b.page.locator("[data-home-header]");
    await expect(header.getByRole("img", { name: /^Workspace: / })).toBeVisible();
    await expect(header.getByRole("heading", { level: 1 })).not.toBeEmpty();
    await expect(header.getByRole("button", { name: /^Profile and status/ })).toBeVisible();
    await expect(header.getByRole("link", { name: /^Search / })).toHaveAttribute(
      "href",
      `/w/${WORKSPACE}/search`,
    );

    const tiles = b.page.getByRole("navigation", { name: "Catch up" }).getByRole("link");
    await expect(tiles).toHaveText([/Unreads/, /Threads/, /Saved/]);
    await expect(b.page.locator('[data-tile="unreads"] [data-tile-mark]')).toHaveText("1");

    const channels = home(b.page).getByRole("navigation", { name: "Channels" });
    const link = channels.getByRole("link", { name: new RegExp(channel.name) });
    await expect(link.locator("[data-unread-badge]")).toContainText("1");
    await expect(channels.getByRole("button", { name: "Create a channel" })).toBeVisible();
    await expect(channels.getByRole("link", { name: "Browse channels" })).toBeVisible();
    await expect(channels.getByRole("link", { name: "Invite people" })).toHaveCount(0);
    await expect(home(b.page).getByRole("navigation", { name: "Direct messages" })).toBeVisible();

    // Live: another message raises the row's count.
    await postMessage(a.page, channel.id, `live ${stamp()}`);
    await expect(link.locator("[data-unread-badge]")).toContainText("2", { timeout: 10_000 });

    // New message: the floating button opens the dialog.
    await b.page.locator('[data-new-message="fab"]').click();
    const dialog = b.page.getByRole("dialog", { name: "New message" });
    await expect(dialog).toBeVisible();
    await b.page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await link.click();
    await expect(b.page).toHaveURL(channelPath(channel.id));
    await expect(backButton(b.page)).toHaveAccessibleName("Back to Home");

    // Reading it there and going Back (the browser's back, a cached page): Home isn't stale.
    await live(b.page);
    await backButton(b.page).click();
    await expect(b.page).toHaveURL(tabPath("home"));
    await expect(link.locator("[data-unread-badge]")).toHaveCount(0, { timeout: 10_000 });
    await expect(b.page.locator('[data-tile="unreads"] [data-tile-mark]')).toHaveCount(0, {
      timeout: 10_000,
    });
  });

  test("AC-111 c3 · a guest's Home lists only their conversations, with no Create, Browse or Invite", async ({
    page,
  }) => {
    await signIn(page, "meera@acme.test");
    const lists = await goHome(page);
    const channels = lists.getByRole("navigation", { name: "Channels" });
    await expect(channels.getByRole("link", { name: /project-x/ })).toBeVisible();
    await expect(channels.getByRole("link", { name: /^general/ })).toHaveCount(0);
    await expect(channels.getByRole("button", { name: "Create a channel" })).toHaveCount(0);
    await expect(channels.getByRole("link", { name: "Browse channels" })).toHaveCount(0);
    await expect(channels.getByRole("link", { name: "Invite people" })).toHaveCount(0);
  });

  test("AC-110 c6 AC-113 c6 · DMs lists conversations with presence, preview and time, live; the DMs and Activity tabs count what's unread @smoke", async ({
    browser,
  }) => {
    const a = await phone(browser, "dma");
    const b = await phone(browser, "dmb");
    await b.page.goto(tabPath("dms"));
    await ready(b.page);
    await expect(b.page.getByRole("heading", { level: 1, name: "Direct messages" })).toBeVisible();
    await expect(b.page.locator("[data-dms]").getByText("No direct messages yet")).toBeVisible();
    await expect(tabMark(b.page, "DMs")).toHaveCount(0);

    const dm = await startDm(a.page, b.user.id);
    const tag = stamp();
    await postMessage(a.page, dm, `build notes ${tag}`);
    const entry = dmRow(b.page, a.user.name);
    await expect(entry).toBeVisible({ timeout: 10_000 });
    await expect(entry.locator("[data-dm-preview]")).toHaveText(`build notes ${tag}`, {
      timeout: 10_000,
    });
    await expect(entry.locator("time")).toBeVisible();
    await expect(entry.locator("[data-presence]")).toBeAttached();
    await expect(entry.locator("[data-unread-badge]")).toContainText("1", { timeout: 10_000 });
    await expect(tabMark(b.page, "DMs")).toHaveText("1", { timeout: 10_000 });
    await expect(tab(b.page, "DMs")).toHaveAccessibleName(/1 unread direct messages/);
    await expect(tabMark(b.page, "Activity")).toHaveText("1", { timeout: 10_000 });

    // Opening it reads it; Back returns to DMs, where the person's own reply reads "You: …".
    await entry.click();
    await expect(b.page).toHaveURL(channelPath(dm));
    await expect(backButton(b.page)).toHaveAccessibleName("Back to DMs");
    await live(b.page);
    await postMessage(b.page, dm, `on my way ${tag}`);
    await expect(b.page.getByText(`on my way ${tag}`)).toBeVisible();
    await backButton(b.page).click();
    await expect(b.page).toHaveURL(tabPath("dms"));
    await expect(entry.locator("[data-dm-preview]")).toHaveText(`You: on my way ${tag}`, {
      timeout: 10_000,
    });
    await expect(entry.locator("[data-unread-badge]")).toHaveCount(0, { timeout: 10_000 });
    await expect(tabMark(b.page, "DMs")).toHaveCount(0, { timeout: 10_000 });
  });

  test("AC-113 c7 · Find a DM filters by name; nobody sees a conversation, or its preview, they're not in", async ({
    browser,
  }) => {
    const a = await phone(browser, "fda");
    const b = await phone(browser, "fdb");
    const c = await phone(browser, "fdc");
    const ab = await startDm(a.page, b.user.id);
    const secret = `secret ${stamp()}`;
    await postMessage(a.page, ab, secret);
    await startDm(a.page, c.user.id);

    await a.page.goto(tabPath("dms"));
    await expect(dmRow(a.page, b.user.name)).toBeVisible();
    await expect(dmRow(a.page, c.user.name)).toBeVisible();
    const find = a.page.getByRole("searchbox", { name: "Find a DM" });
    await find.fill(b.user.name.toUpperCase());
    await expect(dmRow(a.page, b.user.name)).toBeVisible();
    await expect(dmRow(a.page, c.user.name)).toHaveCount(0);
    await find.fill("nobody-by-this-name");
    await expect(a.page.getByText("No conversations match")).toBeVisible();

    // c shares a conversation with a, not a's conversation with b.
    await c.page.goto(tabPath("dms"));
    await expect(dmRow(c.page, a.user.name)).toBeVisible();
    await expect(dmRow(c.page, a.user.name).locator("[data-dm-preview]")).toHaveText(
      "No messages yet",
    );
    await expect(c.page.locator("[data-dm-row]")).toHaveCount(1);
    await expect(c.page.getByText(secret)).toHaveCount(0);
  });

  test("AC-112 c6 · the tab bar hides while the on-screen keyboard is open", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "kbd");
    await page.goto(tabPath("dms"));
    await expect(tabBar(page)).toBeVisible();
    const find = page.getByRole("searchbox", { name: "Find a DM" });
    await find.tap();
    await expect(find).toBeFocused();
    await expect(tabBar(page)).toBeHidden();
    await find.blur();
    await expect(tabBar(page)).toBeVisible();
  });

  test("AC-114 c1 · Activity is a tab with a large title; an item opens its conversation with Back to Activity", async ({
    browser,
  }) => {
    const { a, b, channel } = await phonePair(browser);
    await postMessage(a.page, channel.id, `${mention(b.user)} look ${stamp()}`);
    await b.page.goto(tabPath("activity"));
    const heading = b.page.getByRole("heading", { level: 1, name: "Activity" });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS("font-size", "28px");
    await expect(appBar(b.page)).toBeHidden();
    await expect(tab(b.page, "Activity")).toHaveAttribute("aria-current", "page");
    const item = b.page
      .getByRole("list", { name: "Activity" })
      .locator("[data-activity-item]")
      .first();
    await expect(item).toBeVisible();
    await item.click();
    await expect(b.page).toHaveURL(new RegExp(`/c/${channel.id}`));
    await expect(backButton(b.page)).toHaveAccessibleName("Back to Activity");
  });

  test("AC-115 c1 · You: the person, their status controls, Saved, Scheduled, Preferences and Sign out; Invite people for admins only", async ({
    browser,
  }) => {
    const { user, page } = await phone(browser, "you");
    await page.goto(tabPath("you"));
    await ready(page);
    await expect(page.getByRole("heading", { level: 1, name: user.name })).toBeVisible();
    await expect(page.locator("[data-you-presence]")).toContainText(/Active|Away/);
    const controls = page.getByRole("region", { name: "Status and notifications" });
    await expect(controls.getByText("Status message")).toBeVisible();
    await expect(controls.getByRole("radio", { name: "Away" })).toBeAttached();
    await expect(controls.getByRole("group", { name: "Do not disturb" })).toBeVisible();
    const places = page.getByRole("navigation", { name: "Your places" }).getByRole("link");
    await expect(places).toHaveText(["Saved items", "Scheduled messages", "Preferences"]);

    await controls.getByRole("radio", { name: "Away" }).check();
    await expect(page.locator("[data-you-presence]")).toContainText("Away", { timeout: 10_000 });

    await places.filter({ hasText: "Preferences" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${WORKSPACE}/settings`));
    await expect(backButton(page)).toHaveAccessibleName("Back to You");
    await backButton(page).click();
    await expect(page).toHaveURL(tabPath("you"));

    // An admin also gets Invite people (the same rule as the sidebar's link).
    const role = (to: string) =>
      sql(
        `update public.workspace_member set role = '${to}' where user_id = '${user.id}' and workspace_id = '${WORKSPACE}'`,
      );
    role("admin");
    try {
      await page.reload();
      await expect(places.filter({ hasText: "Invite people" })).toBeVisible();
    } finally {
      role("member");
    }

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("AC-110 c8 · on every tab each control a finger taps is at least 44 × 44 px", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "big");
    await page.setViewportSize({ width: 360, height: 760 });
    for (const name of ["home", "dms", "activity", "you"] as const) {
      await page.goto(tabPath(name));
      await expect(tabBar(page)).toBeVisible();
      expect(await smallTargets(page), name).toEqual([]);
    }
  });

  test("AC-103 c8 · Search and the profile menu from the app bar", async ({ browser }) => {
    const { page } = await phone(browser, "bar");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    await appBar(page)
      .getByRole("button", { name: /^Profile and status/ })
      .click();
    const profile = page.getByRole("dialog", { name: "Profile" });
    await expect(profile).toBeVisible();
    await profile.getByRole("button", { name: "Close" }).click();
    await appBar(page).getByRole("link", { name: "Search" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${WORKSPACE}/search`));
    await expect(appBar(page).locator("[data-app-bar-title]")).toHaveText("Search");
  });
});

test.describe("phone messages", () => {
  test("AC-105 c9 · a long press opens the action sheet; react, reply in thread and copy a link from it @smoke", async ({
    browser,
  }) => {
    const { a, b, channel } = await phonePair(browser);
    await b.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const text = `press ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    const message = row(b.page, text);

    // No permanent bar: one More actions button per message.
    await expect(message.locator("[data-action-bar]")).toBeHidden();
    await expect(message.getByRole("button", { name: "More actions" })).toBeVisible();

    await longPress(message);
    await expect(sheet(b.page)).toBeVisible();
    await expect(
      sheet(b.page)
        .getByRole("group", { name: "Quick reactions" })
        .locator("[data-quick-reaction]"),
    ).toHaveCount(6);
    await expect(sheet(b.page).getByRole("button", { name: "More reactions" })).toBeVisible();
    const items = sheet(b.page).getByRole("menu", { name: "More actions" }).getByRole("menuitem");
    await expect(items).toHaveText([
      "Reply in thread",
      "Save message",
      "Mark unread",
      "Remind me about this",
      "Pin message",
      "Copy link",
    ]);
    await sheet(b.page).getByRole("button", { name: "👍" }).click();
    await expect(sheet(b.page)).toBeHidden();
    await expect(message.getByRole("button", { name: "👍 1" })).toBeVisible();

    await longPress(message);
    await sheet(b.page).getByRole("menuitem", { name: "Reply in thread" }).click();
    const thread = b.page.getByRole("complementary", { name: "Thread" });
    await expect(thread).toBeVisible();
    // Full screen on a phone, with a way back.
    const box = (await thread.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(b.page.viewportSize()!.width - 1);
    await thread.getByRole("button", { name: "Close thread" }).click();
    await expect(thread).toBeHidden();

    const opened = await openActionSheet(message);
    await opened.getByRole("menuitem", { name: "Copy link" }).click();
    await expect(b.page.locator("[data-toast]", { hasText: "Link copied" })).toBeVisible();
    expect(await b.page.evaluate(() => navigator.clipboard.readText())).toContain(channel.id);
  });

  test("AC-105 c10 · a press that moves (a scroll) or starts on a link doesn't open the sheet; the button works by keyboard", async ({
    browser,
  }) => {
    const { a, b, channel } = await phonePair(browser);
    const text = `scroll ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await postMessage(a.page, channel.id, `see https://example.com/${stamp()}`);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);

    await longPress(row(b.page, text), { move: 30 });
    await expect(sheet(b.page)).toBeHidden();
    await longPress(messages(b.page).getByRole("link", { name: /example\.com/ }), {
      at: "first-line",
    });
    await expect(sheet(b.page)).toBeHidden();

    const more = row(b.page, text).getByRole("button", { name: "More actions" });
    await more.focus();
    await b.page.keyboard.press("Enter");
    await expect(sheet(b.page)).toBeVisible();
    await expect(sheet(b.page).getByRole("button", { name: "👍" })).toBeFocused();
    await b.page.keyboard.press("Escape");
    await expect(sheet(b.page)).toBeHidden();
    await expect(more).toBeFocused();
  });

  test("AC-106 c6 · on a touch screen Enter adds a line and Send sends; 16 px text; the toolbar folds behind Aa @smoke", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "cmp");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const field = composerOf(page, channel.name);
    await expect(field).toHaveCSS("font-size", "16px");

    const tag = stamp();
    await field.fill(`first ${tag}`);
    await field.press("Enter");
    await field.pressSequentially(`second ${tag}`);
    await expect(field).toHaveValue(`first ${tag}\nsecond ${tag}`);
    await expect(row(page, `first ${tag}`)).toHaveCount(0);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(row(page, `first ${tag}`)).toContainText(`second ${tag}`);
    await expect(field).toHaveValue("");

    // Message text stays 15 px.
    await expect(row(page, `first ${tag}`).locator(".body").first()).toHaveCSS("font-size", "15px");

    // The toolbar is folded; Attach, emoji and Send stay, each at least 44 px.
    const toolbar = page.getByRole("toolbar", { name: "Formatting" });
    await expect(toolbar).toBeHidden();
    for (const name of ["Attach files", "Insert emoji", "Formatting options"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Formatting options" }).click();
    await expect(toolbar).toBeVisible();
    await expect(page.getByRole("button", { name: "Formatting options" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
});

test.describe("phone layout", () => {
  test.use({ viewport: { width: 360, height: 760 } });

  for (const [email, role] of [
    ["arjun@acme.test", "admin"],
    ["priya@acme.test", "member"],
    ["meera@acme.test", "guest"],
  ] as const) {
    test(`AC-107 c3 · no screen scrolls sideways at 360 px (${role})`, async ({ page }) => {
      await signIn(page, email);
      await live(page);
      const conversation = new URL(page.url()).pathname;
      const base = `/w/${WORKSPACE}`;
      const routes = [
        conversation,
        `${base}/home`,
        `${base}/dms`,
        `${base}/you`,
        `${base}/activity`,
        `${base}/unreads`,
        `${base}/threads`,
        `${base}/saved`,
        `${base}/scheduled`,
        `${base}/search?q=hello`,
        `${base}/settings/profile`,
        `${base}/settings/notifications`,
        `${base}/settings/appearance`,
        `${base}/settings/account`,
        ...(role === "guest" ? [] : [`${base}/browse`]),
        ...(role === "admin"
          ? [`${base}/invite`, `${base}/settings/workspace`, `${base}/settings/members`]
          : []),
      ];
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator("main, [data-settings]").first()).toBeVisible();
        const wide = await page.evaluate(() => {
          const width = document.documentElement.clientWidth;
          const offenders: string[] = [];
          if (document.documentElement.scrollWidth > width) offenders.push("document");
          for (const element of document.querySelectorAll<HTMLElement>("body *")) {
            const style = getComputedStyle(element);
            // A code block scrolls inside itself (AC-47); the screen doesn't.
            if (element.closest("pre, [data-code-block]")) continue;
            if (style.overflowX === "auto" || style.overflowX === "scroll") {
              if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0) {
                offenders.push(`${element.tagName.toLowerCase()} scrolls sideways`);
              }
            }
          }
          return offenders;
        });
        expect(wide, route).toEqual([]);
      }
      // On the Home tab too, reached from a conversation by Back (AC-112).
      await page.goto(conversation);
      await openSidebar(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
    });
  }

  test("AC-107 c4 · dialogs open as sheets: section, shortcuts, remind and delete", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "sht");
    await page.setViewportSize({ width: 360, height: 760 });
    const channel = await privateChannel(page);
    const text = `mine ${stamp()}`;
    await postMessage(page, channel.id, text);
    await page.goto(channelPath(channel.id));
    await live(page);
    const size = page.viewportSize()!;
    const fillsWidth = async (dialog: ReturnType<Page["getByRole"]>) => {
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBe(0);
      expect(Math.round(box.width)).toBe(size.width);
      expect(Math.round(box.y + box.height)).toBe(size.height);
    };

    // Shortcuts (full screen).
    await page.keyboard.press("?");
    await fillsWidth(page.getByRole("dialog", { name: "Keyboard shortcuts" }));
    await page.keyboard.press("Escape");

    // Remind me and Delete (bottom sheets), from the action sheet.
    await (
      await openActionSheet(row(page, text))
    )
      .getByRole("menuitem", { name: "Remind me about this" })
      .click();
    await fillsWidth(page.getByRole("dialog", { name: "Remind me about this message" }));
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press("Escape");
    await (
      await openActionSheet(row(page, text))
    )
      .getByRole("menuitem", { name: "Delete message" })
      .click();
    await fillsWidth(page.getByRole("dialog", { name: "Delete message?" }));
    await page.keyboard.press("Escape");

    // New section (a bottom sheet over the Home tab, AC-111).
    const lists = await openSidebar(page);
    await lists.getByRole("button", { name: "New section" }).click();
    await fillsWidth(page.getByRole("dialog", { name: "New section" }));
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "New section" })).toBeHidden();
    await expect(home(page)).toBeVisible();
  });

  test("AC-108 c2 · below tablet every button and link a finger taps is at least 44 × 44 px", async ({
    browser,
  }) => {
    const { a, b, channel } = await phonePair(browser);
    await b.page.setViewportSize({ width: 360, height: 760 });
    const text = `targets ${stamp()}`;
    await postMessage(a.page, channel.id, text);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await row(b.page, text).getByRole("button", { name: "More actions" }).waitFor();

    const small = () => smallTargets(b.page);

    expect(await small(), "conversation").toEqual([]);
    await openSidebar(b.page);
    expect(await small(), "Home tab").toEqual([]);
    await b.page.goto(channelPath(channel.id));
    await live(b.page);
    await openActionSheet(row(b.page, text));
    expect(await small(), "action sheet").toEqual([]);
  });

  test("AC-108 c3 · a tap shows at once and there's no double-tap zoom delay", async ({ page }) => {
    await signIn(page, "priya@acme.test");
    await expect(page.locator("html")).toHaveCSS("touch-action", "manipulation");
  });
});

test.describe("phone device", () => {
  test("AC-109 c9 · viewport-fit=cover, a theme colour and a manifest that installs standalone; signed out too @smoke", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "pwa");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /interactive-widget=resizes-content/,
    );
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", /.+/);
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);

    // The browser fetches these without the session: no redirect to /sign-in.
    const anonymous = await browser.newContext();
    const manifest = await anonymous.request.get(href!, { maxRedirects: 0 });
    expect(manifest.status()).toBe(200);
    const body = (await manifest.json()) as {
      display: string;
      start_url: string;
      icons: { src: string }[];
    };
    expect(body.display).toBe("standalone");
    expect(body.start_url).toBe("/");
    for (const icon of body.icons) {
      const image = await anonymous.request.get(icon.src, { maxRedirects: 0 });
      expect(image.status(), icon.src).toBe(200);
      expect(image.headers()["content-type"]).toBe("image/png");
    }
    // No service worker (MR-6).
    expect(
      await page.evaluate(
        async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
      ),
    ).toBe(0);
  });

  test("AC-109 c10 AC-110 c9 · the app bar, composer, toasts, tab bar and Home header keep clear of the safe areas", async ({
    page,
  }) => {
    await signIn(page, "priya@acme.test");
    await live(page);
    // Emulation has no notch (the insets read 0), so the computed padding can't tell. Instead, for
    // each part, a rule that applies to it here (its media queries match) pads it by
    // env(safe-area-inset-*). This walks the CSS as served, so it holds however the build merges
    // rules (dev or production).
    const padded = (parts: Record<string, string>) =>
      page.evaluate((parts) => {
        const applies = (element: Element) => {
          const found: string[] = [];
          // Tailwind nests a variant's media query inside the class rule (or a build may lower it),
          // so a declaration counts when its own selector, or the rule it is nested in, matches.
          const walk = (rules: CSSRuleList, inside: boolean) => {
            for (const rule of rules) {
              if (rule instanceof CSSMediaRule) {
                if (window.matchMedia(rule.conditionText).matches) walk(rule.cssRules, inside);
              } else if (rule instanceof CSSStyleRule) {
                let matches = false;
                try {
                  matches = element.matches(rule.selectorText);
                } catch {
                  matches = false;
                }
                if (matches && /safe-area-inset/.test(rule.style.cssText))
                  found.push(rule.selectorText);
                if (rule.cssRules?.length) walk(rule.cssRules, matches);
              } else if ("cssRules" in rule) {
                walk((rule as CSSGroupingRule).cssRules, inside);
              } else if (inside && "style" in rule) {
                // CSSNestedDeclarations: the declarations inside a nested media query.
                if (/safe-area-inset/.test((rule as CSSStyleRule).style.cssText))
                  found.push("nested");
              }
            }
          };
          for (const styleSheet of document.styleSheets) {
            try {
              walk(styleSheet.cssRules, false);
            } catch {
              // A sheet from another origin: not ours.
            }
          }
          return found.length > 0;
        };
        return Object.fromEntries(
          Object.entries(parts).map(([name, selector]) => {
            const element = document.querySelector(selector);
            return [name, element ? applies(element) : "missing"];
          }),
        );
      }, parts);
    expect(
      await padded({
        "app bar": "[data-app-bar]",
        composer: "form:has([data-composer-input])",
        toasts: "[data-toasts]",
      }),
    ).toEqual({ "app bar": true, composer: true, toasts: true });
    await goHome(page);
    expect(
      await padded({ "tab bar": "[data-tab-bar]", "Home header": "[data-home-header]" }),
    ).toEqual({ "tab bar": true, "Home header": true });
  });
});

test.describe("phone accessibility", () => {
  for (const colorScheme of THEMES) {
    test(`AC-103 AC-105 AC-106 AC-110 · the frame, action sheet, composer, a thread and the four tabs pass axe (${colorScheme})${colorScheme === "light" ? " @smoke" : ""}`, async ({
      browser,
    }) => {
      const { a, b, channel } = await phonePair(browser);
      await b.page.emulateMedia({ colorScheme });
      const parent = await postMessage(a.page, channel.id, `axe ${stamp()}`);
      await postMessage(a.page, channel.id, `reply ${stamp()}`, parent.id);
      await b.page.goto(channelPath(channel.id));
      await live(b.page);
      await expectNoSeriousA11yViolations(b.page);

      await openActionSheet(row(b.page, "axe"));
      await expectNoSeriousA11yViolations(b.page);
      await b.page.keyboard.press("Escape");

      await b.page.getByRole("button", { name: "Formatting options" }).click();
      await expectNoSeriousA11yViolations(b.page);

      await b.page.goto(`${channelPath(channel.id)}?thread=${parent.id}`);
      await expect(b.page.getByRole("complementary", { name: "Thread" })).toBeVisible();
      await expectNoSeriousA11yViolations(b.page);

      for (const name of ["home", "dms", "activity", "you"] as const) {
        await b.page.goto(tabPath(name));
        await expect(tabBar(b.page)).toBeVisible();
        await expectNoSeriousA11yViolations(b.page);
      }
    });
  }
});

test.describe("phone sign-in", () => {
  for (const colorScheme of THEMES) {
    test(`AC-116 c4 · on a phone the brand band sits above the form sheet, with 48 px fields, show password and no sideways scroll; axe (${colorScheme})${colorScheme === "light" ? " @smoke" : ""}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ colorScheme });
      const page = await context.newPage();
      await page.goto("/sign-in");
      const brand = page.getByRole("region", { name: "About teamspace" });
      const form = page.getByRole("form", { name: "Sign in" });
      await expect(brand.getByText("Where your team talks it through.")).toBeVisible();
      await expect(page.locator("[data-app-picture]")).toHaveAttribute("aria-hidden", "true");
      const band = (await brand.boundingBox())!;
      const sheet = (await form.boundingBox())!;
      expect(sheet.y).toBeGreaterThan(band.y + band.height / 2);
      await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
      for (const field of [page.getByLabel("Email"), page.getByLabel("Password")]) {
        expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      }

      await page.getByLabel("Password").fill("not-the-password");
      const show = page.getByRole("button", { name: "Show password" });
      await expect(show).toHaveAttribute("aria-pressed", "false");
      await show.click();
      await expect(page.getByLabel("Password")).toHaveAttribute("type", "text");
      await expect(show).toHaveAttribute("aria-pressed", "true");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        page.viewportSize()!.width,
      );
      await expectNoSeriousA11yViolations(page);
      await context.close();
    });
  }
});
