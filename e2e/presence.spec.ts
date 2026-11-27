import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD, signIn, waitForLive } from "./support/auth";
import { ACME, createUser, type TestUser } from "./support/users";

// Slice 6 PR 5 · presence, typing and SCR-10 (docs/plans/slice-6.md §3 PR 5; AC-24, AC-25).
// Presence is workspace-wide, so a seed user signed in by another worker would show online in
// every test: the people whose presence is asserted are made for the test, with a private channel
// of their own.

const GENERAL = "c0000000-0000-4000-8000-000000000001";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";
const channelPath = (id: string) => `/w/${ACME}/c/${id}`;
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** A signed-in API call from the page's context, with the Origin the API requires. */
async function api(page: Page, path: string, data: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.post(path, { data, headers: { origin } });
}

/** Signs in a user made for the test: with no channel they land on the workspace home. */
async function signInFresh(browser: Browser, user: TestUser, { clock = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  if (clock) await page.clock.install();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${ACME}`));
  return { context, page };
}

/** Two people made for the test, sharing a private channel of its own, both on its page. */
async function pair(browser: Browser, { clock = false } = {}) {
  const subject = createUser("Pres", ACME);
  const watcher = createUser("Watch", ACME);
  const a = await signInFresh(browser, subject, { clock });
  const b = await signInFresh(browser, watcher);
  const name = `p-${crypto.randomUUID().slice(0, 8)}`;
  const created = await api(a.page, `/api/workspaces/${ACME}/channels`, {
    name,
    visibility: "private",
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await api(a.page, `/api/channels/${id}/members`, { userId: watcher.id })).ok()).toBe(
    true,
  );
  await a.page.goto(channelPath(id));
  await waitForLive(a.page);
  await b.page.goto(channelPath(id));
  await waitForLive(b.page);
  return { subject, watcher, a, b, channel: { id, name } };
}

const list = (page: Page) => page.getByRole("region", { name: /^Messages in #/ });
const rowPresence = (page: Page, text: string) =>
  list(page).locator("[data-message-id]", { hasText: text }).locator("[data-presence]");

async function memberPresence(page: Page, channelName: string, personName: string) {
  const dialog = page.getByRole("dialog", { name: `#${channelName}` });
  if (!(await dialog.isVisible())) {
    await page
      .locator("main header")
      .getByRole("button", { name: /^\d+ members?$/ })
      .click();
  }
  return dialog
    .getByRole("list", { name: "Members" })
    .getByRole("listitem")
    .filter({ hasText: personName })
    .locator("[data-presence]");
}

const typingLine = (page: Page) => page.locator("[data-typing]");

/** SCR-10 from the user avatar in the header (J-12 step 3). */
async function openProfile(page: Page) {
  await page.getByRole("button", { name: /^Profile and status/ }).click();
  const dialog = page.getByRole("dialog", { name: "Profile" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("presence and typing @smoke", () => {
  test("AC-24 · Priya sees Vikram online on his message and in the member list while his page is open", async ({
    browser,
  }) => {
    const { subject, a, b, channel } = await pair(browser);
    const text = `AC-24 online ${stamp()}`;
    expect(
      (
        await api(a.page, `/api/channels/${channel.id}/messages`, {
          body: text,
          clientMsgId: crypto.randomUUID(),
        })
      ).status(),
    ).toBe(201);

    const onRow = rowPresence(b.page, text);
    await expect(onRow).toHaveAttribute("data-presence", "online");
    await expect(onRow).toHaveAccessibleName("online");

    const inList = await memberPresence(b.page, channel.name, subject.name);
    await expect(inList).toHaveAttribute("data-presence", "online");
    await expect(inList).toHaveAccessibleName("online");
  });

  test("AC-24 · when Vikram's page closes he shows away", async ({ browser }) => {
    const { subject, a, b, channel } = await pair(browser);
    const inList = await memberPresence(b.page, channel.name, subject.name);
    await expect(inList).toHaveAttribute("data-presence", "online");

    await a.context.close();
    await expect(inList).toHaveAttribute("data-presence", "away", { timeout: 30_000 });
    await expect(inList).toHaveAccessibleName("away");
  });

  test("AC-24 · after 10 minutes without input Vikram shows away to Priya, and online again when he moves the mouse", async ({
    browser,
  }) => {
    const { subject, a, b, channel } = await pair(browser, { clock: true });
    const inList = await memberPresence(b.page, channel.name, subject.name);
    await expect(inList).toHaveAttribute("data-presence", "online");

    // Fast-forwarded in one step on his page only (plan §5 risk: Realtime heartbeats).
    await a.page.clock.fastForward("10:01");
    await expect(inList).toHaveAttribute("data-presence", "away");

    await a.page.mouse.move(200, 200);
    await a.page.mouse.move(240, 260);
    await expect(inList).toHaveAttribute("data-presence", "online");
  });

  test("AC-24 · choosing away in SCR-10 shows Priya away to Vikram", async ({ browser }) => {
    const { subject, a, b, channel } = await pair(browser);
    const inList = await memberPresence(b.page, channel.name, subject.name);
    await expect(inList).toHaveAttribute("data-presence", "online");

    const profile = await openProfile(a.page);
    await expect(profile.getByText(subject.name)).toBeVisible();
    await expect(profile.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(profile.getByRole("radio", { name: "Online" })).toBeChecked();
    await profile.getByRole("radio", { name: "Away" }).check();
    await expect(inList).toHaveAttribute("data-presence", "away");

    // ADR-0014: a chosen away holds through input until online is chosen.
    await a.page.mouse.move(300, 300);
    await a.page.keyboard.press("Shift");
    await b.page.waitForTimeout(2000);
    await expect(inList).toHaveAttribute("data-presence", "away");

    await profile.getByRole("radio", { name: "Online" }).check();
    await expect(inList).toHaveAttribute("data-presence", "online");
  });

  test('AC-25 · Vikram typing in the channel shows "Vikram is typing…" to Priya, and it clears after he stops', async ({
    browser,
  }) => {
    const { subject, a, b, channel } = await pair(browser);
    await expect(typingLine(b.page)).toHaveText("");

    await a.page.getByRole("textbox", { name: `Message #${channel.name}` }).fill("Hello the");
    await expect(typingLine(b.page)).toHaveText(`${subject.name} is typing…`);
    // His own page doesn't show himself.
    await expect(typingLine(a.page)).toHaveText("");

    // Stopped: gone within 5 s of the last event (api.md §6).
    await expect(typingLine(b.page)).toHaveText("", { timeout: 10_000 });
  });

  test("AC-25 · Meera (guest) never sees typing from #general", async ({ browser }) => {
    const meeraContext = await browser.newContext();
    const meera = await meeraContext.newPage();
    await signIn(meera, "meera@acme.test");
    await meera.goto(channelPath(PROJECT_X));
    await waitForLive(meera);

    const priyaContext = await browser.newContext();
    const priya = await priyaContext.newPage();
    await signIn(priya, "priya@acme.test");
    await priya.goto(channelPath(GENERAL));
    await waitForLive(priya);

    await priya.getByRole("textbox", { name: "Message #general" }).fill("Only #general sees this");
    await meera.waitForTimeout(3000);
    await expect(typingLine(meera)).not.toContainText("Priya");

    // The guard listens: Priya typing in #project-x does reach her.
    await priya.goto(channelPath(PROJECT_X));
    await waitForLive(priya);
    await priya.getByRole("textbox", { name: "Message #project-x" }).fill("Hi Meera");
    await expect(typingLine(meera)).toContainText("Priya");
  });

  for (const width of [360, 1280] as const) {
    test(`a11y · SCR-10 and SCR-04 with the typing line (${width} px)`, async ({ browser }) => {
      const { subject, a, b, channel } = await pair(browser);
      await a.page.setViewportSize({ width, height: 800 });
      await b.page.setViewportSize({ width, height: 800 });

      await a.page.getByRole("textbox", { name: `Message #${channel.name}` }).fill("Typing");
      await expect(typingLine(b.page)).toHaveText(`${subject.name} is typing…`);
      await expectNoSeriousA11yViolations(b.page);

      await openProfile(a.page);
      await expectNoSeriousA11yViolations(a.page);
    });
  }
});
