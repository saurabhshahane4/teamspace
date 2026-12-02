import { expect, type Browser, type Page } from "@playwright/test";
import {
  api,
  channelPath,
  privateChannel,
  requesterPage,
  seedPage,
  WORKSPACE,
} from "./join-requests";
import { waitForLive } from "./auth";
import type { TestUser } from "./users";

// Slice 8 · reactions, formatting, drafts and shortcuts (docs/plans/slice-8.md §2 notes). Tests own
// their channels and users: the posting rate limit and read state are shared across workers.

export { api, channelPath, privateChannel, requesterPage, seedPage, WORKSPACE };

export const PRIYA = "a0000000-0000-4000-8000-000000000002";
export const VIKRAM = "a0000000-0000-4000-8000-000000000004";

export const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Posts through the API from the page's session, waiting out the rate limit (api.md §5). */
export async function postMessage(page: Page, channelId: string, body: string, parentId?: string) {
  for (;;) {
    const response = await api(page, `/api/channels/${channelId}/messages`, {
      body,
      clientMsgId: crypto.randomUUID(),
      ...(parentId ? { parentId } : {}),
    });
    if (response.status() !== 429) {
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string; seq: number };
    }
    const { error } = await response.json();
    await page.waitForTimeout((error.retryAfter ?? 1) * 1000);
  }
}

export async function addMember(owner: Page, channelId: string, userId: string) {
  const response = await api(owner, `/api/channels/${channelId}/members`, { userId });
  expect(response.ok()).toBe(true);
}

/** A channel of Vikram's with Priya in it, and a message of Vikram's to react to. */
export async function sharedChannel(browser: Browser, body = `react ${stamp()}`) {
  const vikram = await seedPage(browser, "vikram@acme.test");
  const channel = await privateChannel(vikram);
  await addMember(vikram, channel.id, PRIYA);
  const message = await postMessage(vikram, channel.id, body);
  const priya = await seedPage(browser, "priya@acme.test");
  return { vikram, priya, channel, message, body };
}

/** A user made for the test, signed in, with `count` private channels of their own. */
export async function userWithChannels(browser: Browser, prefix: string, count: number) {
  const { user, page } = await requesterPage(browser, prefix);
  const channels: { id: string; name: string }[] = [];
  for (let n = 0; n < count; n++) channels.push(await privateChannel(page));
  return { user: user as TestUser, page, channels };
}

export const messages = (page: Page) => page.getByRole("region", { name: /^Messages in #/ });
export const row = (page: Page, text: string) =>
  messages(page).locator("[data-message-id]", { hasText: text });
export const sidebar = (page: Page) => page.getByRole("navigation", { name: "Channels" }).first();
export const sidebarLink = (page: Page, name: string) =>
  sidebar(page).getByRole("link", { name: new RegExp(name) });
export const composer = (page: Page, name: string) => page.getByLabel(`Message #${name}`);

/** Waits until the open channel's private Realtime topic is joined (set-up, as `waitForLive`). */
export async function live(page: Page) {
  await waitForLive(page);
}
