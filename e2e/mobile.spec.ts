import { expect, test, type Browser, type Page } from "@playwright/test";
import { THEMES, expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn } from "./support/auth";
import { signInAs } from "./support/join-requests";
import {
  appBar,
  drawer,
  longPress,
  menuButton,
  openActionSheet,
  openSidebar,
} from "./support/mobile";
import { mention } from "./support/notifications";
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
import { createUser } from "./support/users";

// Slice 21 · mobile and responsive on a phone (docs/plans/slice-21.md §5.4; AC-103 to AC-109).
// Runs in the `mobile` project only (Pixel 7: 412 px, touch, coarse pointer); pull requests run the
// tests tagged @smoke, `main` runs them all. The pure rules
// (long-press timing and slop, the menu mark, Enter on touch, the sheet's items, the keyboard
// inset) are unit-tested; these check them on the page.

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

const sheet = (page: Page) => page.getByRole("dialog", { name: "Message actions" });
const composerOf = (page: Page, name: string) => page.getByLabel(`Message #${name}`);

test.describe("phone frame", () => {
  test("AC-103 c5 · the app bar names the page; the drawer holds the rail and the channels, and picking one closes it and focuses the conversation @smoke", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "drw");
    const first = await privateChannel(page);
    const second = await privateChannel(page);
    await page.goto(channelPath(first.id));
    await live(page);

    // The app bar: menu, the conversation's name, Search and the avatar; no top bar, no rail.
    await expect(appBar(page)).toBeVisible();
    await expect(appBar(page).locator("[data-app-bar-title]")).toHaveText(`#${first.name}`);
    await expect(appBar(page).getByRole("link", { name: "Search" })).toBeVisible();
    await expect(appBar(page).getByRole("button", { name: /^Profile and status/ })).toBeVisible();
    await expect(page.locator("[data-top-bar]")).toBeHidden();
    await expect(page.locator("[data-app-rail]")).toBeHidden();
    await expect(
      page.locator("aside").filter({ has: page.locator("[data-sidebar-item]") }),
    ).toBeHidden();

    const sidebar = await openSidebar(page);
    // At most 320 px and 85 % of the width, from the left edge, over a scrim.
    const box = (await sidebar.boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(box.x).toBe(0);
    expect(box.width).toBeLessThanOrEqual(Math.min(320, width * 0.85) + 1);
    await expect(sidebar.locator("[data-drawer-workspace]")).toBeVisible();
    for (const name of ["Home", "Activity", "Unreads", "Threads", "Saved"]) {
      await expect(
        sidebar
          .getByRole("navigation", { name: "Workspace" })
          .getByRole("link", { name: new RegExp(`^${name}`) }),
      ).toBeVisible();
    }
    const channels = sidebar.getByRole("navigation", { name: "Channels" });
    // The current conversation's row has focus.
    await expect(channels.getByRole("link", { name: new RegExp(first.name) })).toBeFocused();

    await channels.getByRole("link", { name: new RegExp(second.name) }).click();
    await expect(page).toHaveURL(channelPath(second.id));
    await expect(drawer(page)).toBeHidden();
    await expect(appBar(page).locator("[data-app-bar-title]")).toHaveText(`#${second.name}`);
    await expect(page.getByRole("heading", { level: 1, name: `#${second.name}` })).toBeFocused();
  });

  test("AC-103 c6 · the drawer closes with Esc, the scrim and a swipe to the left, and focus returns to the menu button", async ({
    browser,
  }) => {
    const { page } = await phone(browser, "cls");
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

  test("AC-103 c7 · the menu button shows a dot for unread messages elsewhere and a count for mentions elsewhere", async ({
    browser,
  }) => {
    const { a, b, channel } = await phonePair(browser);
    const other = await privateChannel(b.page);
    await b.page.goto(channelPath(other.id));
    await live(b.page);
    // The mark on the visible menu button (the top bar's copy is there too, hidden below tablet).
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
      // With the drawer open too.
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

    // New section (a bottom sheet over the drawer).
    const sidebar = await openSidebar(page);
    await sidebar.getByRole("button", { name: "New section" }).click();
    await fillsWidth(page.getByRole("dialog", { name: "New section" }));
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "New section" })).toBeHidden();
    await expect(drawer(page)).toBeVisible();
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

    const small = () =>
      b.page.evaluate(() => {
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
            const name =
              element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30);
            found.push(
              `${element.tagName.toLowerCase()} "${name}" ${Math.round(width)}×${Math.round(height)}`,
            );
          }
        }
        return found;
      });

    expect(await small(), "conversation").toEqual([]);
    await openSidebar(b.page);
    expect(await small(), "drawer").toEqual([]);
    await b.page.keyboard.press("Escape");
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

  test("AC-109 c10 · the app bar, composer and drawer keep clear of the safe areas", async ({
    page,
  }) => {
    await signIn(page, "priya@acme.test");
    await live(page);
    // Emulation has no notch (the insets read 0), so the computed padding can't tell. Instead, for
    // each part, a rule that applies to it here (its media queries match) pads it by
    // env(safe-area-inset-*). This walks the CSS as served, so it holds however the build merges
    // rules (dev or production).
    const sheet = await openSidebar(page);
    await expect(sheet).toBeVisible();
    const padded = await page.evaluate(() => {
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
      const parts: Record<string, string> = {
        "app bar": "[data-app-bar]",
        composer: "form:has([data-composer-input])",
        drawer: "dialog[data-drawer]",
        toasts: "[data-toasts]",
      };
      return Object.fromEntries(
        Object.entries(parts).map(([name, selector]) => {
          const element = document.querySelector(selector);
          return [name, element ? applies(element) : "missing"];
        }),
      );
    });
    expect(padded).toEqual({ "app bar": true, composer: true, drawer: true, toasts: true });
  });
});

test.describe("phone accessibility", () => {
  for (const colorScheme of THEMES) {
    test(`AC-103 AC-105 AC-106 · the frame, drawer, action sheet, composer and a thread pass axe (${colorScheme})${colorScheme === "light" ? " @smoke" : ""}`, async ({
      browser,
    }) => {
      const { a, b, channel } = await phonePair(browser);
      await b.page.emulateMedia({ colorScheme });
      const parent = await postMessage(a.page, channel.id, `axe ${stamp()}`);
      await postMessage(a.page, channel.id, `reply ${stamp()}`, parent.id);
      await b.page.goto(channelPath(channel.id));
      await live(b.page);
      await expectNoSeriousA11yViolations(b.page);

      await openSidebar(b.page);
      await expectNoSeriousA11yViolations(b.page);
      await b.page.keyboard.press("Escape");

      await openActionSheet(row(b.page, "axe"));
      await expectNoSeriousA11yViolations(b.page);
      await b.page.keyboard.press("Escape");

      await b.page.getByRole("button", { name: "Formatting options" }).click();
      await expectNoSeriousA11yViolations(b.page);

      await b.page.goto(`${channelPath(channel.id)}?thread=${parent.id}`);
      await expect(b.page.getByRole("complementary", { name: "Thread" })).toBeVisible();
      await expectNoSeriousA11yViolations(b.page);
    });
  }
});
