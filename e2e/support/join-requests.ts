import { expect, type Browser, type Page } from "@playwright/test";
import { SEED_PASSWORD, SETUP_TIMEOUT, signIn } from "./auth";
import { ACME, createUser, sql, sqlValue, type TestUser } from "./users";

// Slice 7 · join requests (docs/plans/slice-7.md §2 notes). Requests are rate limited per user and
// a decline blocks for 7 days, so every requester is a user made for the test, and every channel
// is the test's own.

export const WORKSPACE = ACME;
export const channelPath = (id: string) => `/w/${WORKSPACE}/c/${id}`;

/** A signed-in API call from the page's context, with the Origin the API requires. */
export async function api(page: Page, path: string, data?: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.post(path, { data: data ?? {}, headers: { origin } });
}

/** Signs a user made for the test in through SCR-01 and waits until they've landed. */
export async function signInAs(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}/, { timeout: SETUP_TIMEOUT });
}

/** A page signed in as a seed user, in a context of its own. */
export async function seedPage(browser: Browser, email: string, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}

/** A workspace member made for this test (in no channel), signed in on a page of their own. */
export async function requesterPage(browser: Browser, prefix: string, width = 1280) {
  const user: TestUser = createUser(prefix, WORKSPACE);
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await context.newPage();
  await signInAs(page, user.email);
  return { user, page };
}

/** A private channel of the test's own, made by `owner`'s user; returns its id and name. */
export async function privateChannel(owner: Page) {
  const name = `jr-${crypto.randomUUID().slice(0, 8)}`;
  const created = await api(owner, `/api/workspaces/${WORKSPACE}/channels`, {
    name,
    visibility: "private",
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  return { id, name };
}

/** Asks to join through the API from the requester's page; returns the request id. */
export async function requestToJoin(page: Page, channelId: string) {
  const response = await api(page, `/api/channels/${channelId}/join-requests`);
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The id of the channel's one pending request (made through the UI, so the test can't see it). */
export function pendingRequestId(channelId: string) {
  return sqlValue(
    `select id from public.join_request where channel_id = '${channelId}' and status = 'pending'`,
  );
}

/** Moves a request's dates into the past (time travel without waiting; plan §2 notes). */
export function backdate(requestId: string, set: "decided_at" | "expires_at", days: number) {
  sql(
    `update public.join_request set ${set} = now() - interval '${days} days' where id = '${requestId}'`,
  );
}

/** The date `days` from now in the page's locale, as the declined state writes it (AC-33). */
export function dateIn(page: Page, days: number) {
  return page.evaluate(
    (ms) => new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(Date.now() + ms),
    days * 86_400_000,
  );
}
