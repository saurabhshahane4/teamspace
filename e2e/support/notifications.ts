import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { api, channelPath, privateChannel, signInAs, WORKSPACE } from "./join-requests";
import { addMember, postMessage } from "./polish";
import { createUser, type TestUser } from "./users";

// Slice 11 · activity, mute, do-not-disturb and browser notifications (docs/plans/slice-11.md §3.5).
// Tests own their users and channels: the posting rate limit and read state are shared across workers.

export { channelPath, WORKSPACE };

/** A mention of a user, as the composer stores it (ADR-0007). */
export const mention = (user: { id: string }) => `<@${user.id}>`;

/** A PUT or DELETE from the page's session, with the Origin the API requires. */
export async function call(page: Page, method: "PUT" | "DELETE", path: string, data?: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.fetch(path, { method, headers: { origin }, ...(data ? { data } : {}) });
}

/**
 * Replaces `window.Notification` with a recorder and makes the tab's focus controllable, before any
 * page script runs (ADR-0019). `window.__focused` decides `document.hasFocus()`; `__asks` counts the
 * calls to `requestPermission`; `__notifications` holds what would have been shown.
 */
export const RECORDER = `
  window.__focused = true;
  window.__asks = 0;
  window.__notifications = [];
  document.hasFocus = () => window.__focused !== false;
  class FakeNotification {
    constructor(title, options) {
      this.title = title;
      this.options = options || {};
      this.onclick = null;
      window.__notifications.push({ title, body: this.options.body, tag: this.options.tag });
      window.__last = this;
    }
    close() {}
    static get permission() { return window.__permission || 'default'; }
    static async requestPermission() { window.__asks += 1; window.__permission = 'granted'; return 'granted'; }
  }
  Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true, writable: true });
`;

/** Gives every page of the context the recorder; the permission starts as the browser's default. */
export async function recordNotifications(context: BrowserContext, permission = "default") {
  await context.addInitScript(`window.__permission = ${JSON.stringify(permission)};\n${RECORDER}`);
}

/** Makes the tab look focused or unfocused to the app. */
export async function focusTab(page: Page, focused: boolean) {
  await page.evaluate((value) => {
    const w = window as unknown as { __focused: boolean };
    w.__focused = value;
    window.dispatchEvent(new Event(value ? "focus" : "blur"));
  }, focused);
}

export const shown = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __notifications: { title: string; body: string; tag: string }[] })
        .__notifications,
  );

/** Waits until the layout's `user:{id}` subscription is joined (every workspace page has it). */
export async function ready(page: Page) {
  await expect(page.locator('[data-user-events="joined"]')).toBeAttached({ timeout: 15_000 });
}

export interface Person {
  user: TestUser;
  page: Page;
}

/** A user made for the test, signed in on a page of their own (optionally with the recorder). */
export async function person(
  browser: Browser,
  prefix: string,
  {
    width = 1280,
    recorder = false,
    permission = "default",
  }: { width?: number; recorder?: boolean; permission?: "default" | "granted" } = {},
): Promise<Person & { context: BrowserContext }> {
  const user = createUser(prefix, WORKSPACE);
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    ...(permission === "granted" ? { permissions: ["notifications"] } : {}),
  });
  if (recorder) await recordNotifications(context, permission);
  const page = await context.newPage();
  await signInAs(page, user.email);
  return { user, page, context };
}

/** Two people in one private channel of the test's own; `a` made it. */
export async function pair(
  browser: Browser,
  options: { recorder?: boolean; width?: number; permission?: "default" | "granted" } = {},
) {
  const a = await person(browser, "ana", { width: options.width });
  const b = await person(browser, "bob", options);
  const channel = await privateChannel(a.page);
  await addMember(a.page, channel.id, b.user.id);
  return { a, b, channel };
}

export { postMessage, api };

/** Waits for the sidebar's Activity count to read `n` ("" means no badge). */
export async function expectActivityCount(page: Page, n: number) {
  const badge = page.locator("[data-activity-badge]").first();
  if (n === 0) await expect(badge).toHaveCount(0, { timeout: 10_000 });
  else await expect(badge).toContainText(String(n), { timeout: 10_000 });
}

export const activityLink = (page: Page) =>
  page
    .getByRole("navigation", { name: "Channels" })
    .first()
    .getByRole("link", { name: /^Activity/ });
export const activityList = (page: Page) => page.getByRole("list", { name: "Activity" });
export const activityItem = (page: Page, text: string | RegExp) =>
  activityList(page).locator("[data-activity-item]", { hasText: text });
export const profileButton = (page: Page) =>
  page.getByRole("button", { name: /^Profile and status/ });
