import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD, signIn } from "./support/auth";
import { frameGaps, watchFrame, watchNavigationsTo } from "./support/navigation";

// Slice 3 · SCR-06 members and settings, leaving and the SCR-02 empty state
// (docs/plans/slice-3.md §3 PR 5). Tests that add or remove members work on channels they create
// with a random suffix, so seed memberships used by other specs never change (plan §5 risk).

const WORKSPACE = "b0000000-0000-4000-8000-000000000001";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const FINANCE = "c0000000-0000-4000-8000-000000000002";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const channelPath = (id: string) => `/w/${WORKSPACE}/c/${id}`;
const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/** A signed-in API call from the page's context (cookies), with the Origin the API requires. */
async function api(page: Page, path: string, data?: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.post(path, { data: data ?? {}, headers: { origin } });
}

/** Creates a channel through the API as the page's user; returns its id. */
async function createChannel(page: Page, name: string, visibility: "public" | "private") {
  const response = await api(page, `/api/workspaces/${WORKSPACE}/channels`, { name, visibility });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * A workspace member made for one test, in no channel (plan §5 risk: leaving the last channel
 * must not change the seed users). Written straight into the local stack's database, the way the
 * seed creates users. Local development credentials only.
 */
function createMember(name: string) {
  const id = crypto.randomUUID();
  const email = `${name.toLowerCase()}@acme.test`;
  const url =
    process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const sql = `
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated',
      '${email}', extensions.crypt('${SEED_PASSWORD}', extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"]}', jsonb_build_object('display_name', '${name}'),
      now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), '${id}', '${id}',
      jsonb_build_object('sub', '${id}', 'email', '${email}', 'email_verified', true),
      'email', now(), now(), now());
    insert into public.profile (id, display_name, avatar_color, last_workspace_id)
    values ('${id}', '${name}', 5, '${WORKSPACE}');
    insert into public.workspace_member (workspace_id, user_id, role)
    values ('${WORKSPACE}', '${id}', 'member');`;
  execFileSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-c", sql]);
  return { id, email };
}

/** Opens SCR-06 from the channel header's member count (SCR-04 entry point). */
async function openMembers(page: Page, channelName: string) {
  await page
    .locator("main header")
    .getByRole("button", { name: /^\d+ members?$/ })
    .click();
  const dialog = page.getByRole("dialog", { name: `#${channelName}` });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Marks the document so a test can prove a change arrived without a reload. */
async function markDocument(page: Page) {
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__sameDocument = true;
  });
}
async function expectSameDocument(page: Page) {
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).__sameDocument),
  ).toBe(true);
}

test.describe("channel members and settings @smoke", () => {
  test('AC-08 · Priya adds Vikram to a private channel from "Add people"; Vikram\'s sidebar shows it without reload', async ({
    browser,
  }) => {
    const priya = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage();
    await signIn(priya, "priya@acme.test");
    const name = unique("launch");
    const id = await createChannel(priya, name, "private");

    const vikram = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage();
    await signIn(vikram, "vikram@acme.test");
    await expect(vikram.locator('[data-user-realtime="joined"]')).toBeVisible();
    await markDocument(vikram);
    const sidebar = vikram.getByRole("navigation", { name: "Channels" });
    await expect(sidebar.getByRole("link", { name: `${name} (private)` })).toHaveCount(0);

    await priya.goto(channelPath(id));
    const dialog = await openMembers(priya, name);
    await dialog.getByRole("button", { name: "Add people" }).click();
    await dialog.getByLabel("Search people").fill("Vikram");
    await dialog.getByRole("button", { name: "Add Vikram" }).click();
    await expect(
      dialog.getByRole("list", { name: "Members" }).getByRole("listitem").filter({
        hasText: "Vikram",
      }),
    ).toBeVisible();

    await expect(sidebar.getByRole("link", { name: `${name} (private)` })).toBeVisible({
      timeout: 5_000,
    });
    await expectSameDocument(vikram);
  });

  test('AC-08 · existing members show "In channel" in the Add people search', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    const name = unique("in-channel");
    const id = await createChannel(page, name, "private");
    expect((await api(page, `/api/channels/${id}/members`, { userId: VIKRAM })).status()).toBe(201);

    await page.goto(channelPath(id));
    const dialog = await openMembers(page, name);
    await dialog.getByRole("button", { name: "Add people" }).click();
    await dialog.getByLabel("Search people").fill("Vikram");
    const result = dialog.getByRole("list", { name: "People" }).getByRole("listitem").filter({
      hasText: "Vikram",
    });
    await expect(result.getByText("In channel")).toBeVisible();
    await expect(result.getByRole("button", { name: "Add Vikram" })).toHaveCount(0);

    // Guests can't be added until invitations exist (Slice 4, Q-S1-2), so they aren't offered.
    await dialog.getByLabel("Search people").fill("Meera");
    await expect(dialog.getByText("No people match 'Meera'")).toBeVisible();
  });

  test("AC-11 · the Members tab lists every member with the Guest label on Meera", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    await page.goto(channelPath(PROJECT_X));
    const count = await page
      .locator("main header")
      .getByRole("button", { name: /^\d+ members?$/ })
      .textContent();
    const dialog = await openMembers(page, "project-x");
    await expect(dialog.getByRole("tab", { name: "Members" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const members = dialog.getByRole("list", { name: "Members" }).getByRole("listitem");
    await expect(members).toHaveCount(Number.parseInt(count ?? "", 10));
    await expect(members.filter({ hasText: "Priya" })).toBeVisible();
    await expect(members.filter({ hasText: "Meera" }).getByText("Guest")).toBeVisible();
    await expect(members.filter({ hasText: "Priya" }).getByText("Guest")).toHaveCount(0);
    // Member, private channel: "Add people" is shown (SCR-06 role variants).
    await expect(dialog.getByRole("button", { name: "Add people" })).toBeVisible();
  });

  test("AC-11 · Vikram changes the #finance topic in Settings; the header shows it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "vikram@acme.test");
    await page.goto(channelPath(FINANCE));
    const dialog = await openMembers(page, "finance");
    await dialog.getByRole("tab", { name: "Settings" }).click();
    await expect(dialog.getByText("Private: only people who are added can see it.")).toBeVisible();

    const topic = `Budgets and forecasts ${Date.now()}`;
    await dialog.getByLabel("Topic").fill(topic);
    await dialog.getByRole("button", { name: "Save topic" }).click();
    await expect(dialog.getByText("Topic saved")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("main header").getByText(topic)).toBeVisible();
  });

  test("AC-10 c1 · Priya leaves a private channel after the private warning; it leaves her sidebar and #general opens without a blank frame", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    const name = unique("leaving");
    const id = await createChannel(page, name, "private");
    await page.goto(channelPath(id));
    const sidebar = page.getByRole("navigation", { name: "Channels" });
    await expect(sidebar.getByRole("link", { name: `${name} (private)` })).toBeVisible();

    const dialog = await openMembers(page, name);
    await dialog.getByRole("tab", { name: "Settings" }).click();
    await dialog.getByRole("button", { name: "Leave channel" }).click();
    const confirm = page.getByRole("alertdialog", { name: `Leave #${name}?` });
    await expect(confirm.getByText("You'll need to be added again to return")).toBeVisible();
    const workspacePage = watchNavigationsTo(page, `/w/${WORKSPACE}`);
    await watchFrame(page);
    await confirm.getByRole("button", { name: "Leave" }).click();

    // The next sidebar channel (#general) opens in one navigation, never through /w/:id's
    // redirect; the one she left is gone from the list.
    await expect(page).toHaveURL(channelPath(GENERAL));
    await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: `${name} (private)` })).toHaveCount(0);
    expect(workspacePage()).toEqual([]);
    expect(await frameGaps(page)).toBe(0);
  });

  test("AC-10 c2 · leaving the last channel shows the empty state with Browse and Create, without a blank frame", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const name = `Leaver${crypto.randomUUID().slice(0, 8)}`;
    const user = createMember(name);

    // A member with no channel lands on the workspace's empty state (SCR-02 "Empty").
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${WORKSPACE}$`));
    // The narrow channel menu inside main repeats the sidebar's text, so read the empty state's heading.
    await expect(
      page.getByRole("main").getByRole("heading", { name: "You're not in any channels yet" }),
    ).toBeVisible();

    expect((await api(page, `/api/channels/${GENERAL}/join`)).status()).toBe(200);
    await page.goto(channelPath(GENERAL));
    const dialog = await openMembers(page, "general");
    await dialog.getByRole("tab", { name: "Settings" }).click();
    await dialog.getByRole("button", { name: "Leave channel" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Leave #general?" });
    // Public channels don't carry the private warning.
    await expect(confirm.getByText("You'll need to be added again to return")).toHaveCount(0);
    await watchFrame(page);
    await confirm.getByRole("button", { name: "Leave" }).click();

    // One navigation to /w/:id, which renders the empty state itself (no redirect, no blank).
    await expect(page).toHaveURL(new RegExp(`/w/${WORKSPACE}$`));
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: "You're not in any channels yet" }),
    ).toBeVisible();
    expect(await frameGaps(page)).toBe(0);
    await expect(main.getByRole("link", { name: "Browse channels" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Create a channel" })).toBeVisible();
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-06 members, add people, settings and leave confirm (${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await signIn(page, "priya@acme.test");
      await page.goto(channelPath(PROJECT_X));
      const dialog = await openMembers(page, "project-x");
      await expect(dialog.getByRole("list", { name: "Members" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await dialog.getByRole("button", { name: "Add people" }).click();
      await dialog.getByLabel("Search people").fill("Vikram");
      await expect(dialog.getByRole("button", { name: "Add Vikram" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await dialog.getByRole("tab", { name: "Settings" }).click();
      await expect(dialog.getByLabel("Topic")).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await dialog.getByRole("button", { name: "Leave channel" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Leave #project-x?" });
      await expect(confirm).toBeVisible();
      await expectNoSeriousA11yViolations(page);
      await confirm.getByRole("button", { name: "Cancel" }).click();
    });
  }
});
