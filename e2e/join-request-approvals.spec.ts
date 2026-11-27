import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  api,
  backdate,
  channelPath,
  privateChannel,
  requesterPage,
  requestToJoin,
  seedPage,
} from "./support/join-requests";

// Slice 7 PR 5 · SCR-06 "Requests (n)", the header's pending count, approve and decline, and the
// requester's page following the decision without a reload (docs/plans/slice-7.md §3 PR 5;
// screens.md SCR-06 "Requests section in detail"; AC-33, AC-34, AC-14 (5)). Each test has its own
// channel (Vikram's, unless it needs a guest member) and its own requesters.

const PROJECT_X = "c0000000-0000-4000-8000-000000000003";

/** The channel header's member button (its name carries the pending count). */
const memberButton = (page: Page) =>
  page.locator("main header").getByRole("button", { name: /^\d+ members?/ });

async function openMembers(page: Page, channelName: string) {
  await memberButton(page).click();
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

test.describe("join requests: approvers @smoke", () => {
  test("AC-33 · a member with the channel open sees the header count and Requests (1) appear live when someone asks", async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    await vikram.goto(channelPath(channel.id));
    await expect(memberButton(vikram)).toHaveAccessibleName("1 member");
    await expect(vikram.locator('[data-realtime="joined"]')).toBeVisible();
    await markDocument(vikram);

    const first = await requesterPage(browser, "Knock");
    await first.page.goto(channelPath(channel.id));
    await requestToJoin(first.page, channel.id);

    await expect(memberButton(vikram)).toHaveAccessibleName("1 member, 1 join request", {
      timeout: 5_000,
    });
    const dialog = await openMembers(vikram, channel.name);
    await expect(dialog.getByRole("heading", { name: "Requests (1)" })).toBeVisible();
    const requests = dialog.getByRole("list", { name: "Join requests" });
    await expect(requests.getByRole("listitem").filter({ hasText: first.user.name })).toBeVisible();
    await expect(requests.getByText(/^Requested /)).toBeVisible();

    // A second request while SCR-06 is open joins the list live.
    const second = await requesterPage(browser, "Ring");
    await second.page.goto(channelPath(channel.id));
    await requestToJoin(second.page, channel.id);
    await expect(dialog.getByRole("heading", { name: "Requests (2)" })).toBeVisible({
      timeout: 5_000,
    });
    await expect(
      requests.getByRole("listitem").filter({ hasText: second.user.name }),
    ).toBeVisible();
    await expect(memberButton(vikram)).toHaveAccessibleName("1 member, 2 join requests");
    await expectSameDocument(vikram);
  });

  test("AC-33 · approval: the requester's open channel loads messages and enables the composer without a reload", async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const secret = `Roadmap ${Date.now()}`;
    expect(
      (
        await api(vikram, `/api/channels/${channel.id}/messages`, {
          body: secret,
          clientMsgId: crypto.randomUUID(),
        })
      ).status(),
    ).toBe(201);

    const { user, page } = await requesterPage(browser, "Hopeful");
    await page.goto(channelPath(channel.id));
    await page.getByRole("button", { name: "Request to join" }).click();
    await expect(page.getByRole("button", { name: "Request pending" })).toBeDisabled();
    await expect(page.locator('[data-user-realtime="joined"]')).toBeVisible();
    expect(await page.content()).not.toContain(secret);
    await markDocument(page);

    await vikram.goto(channelPath(channel.id));
    const dialog = await openMembers(vikram, channel.name);
    await dialog.getByRole("button", { name: `Approve ${user.name}` }).click();
    await expect(dialog.getByText(`Approved ${user.name}`)).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /^Requests/ })).toHaveCount(0);
    await expect(
      dialog.getByRole("list", { name: "Members" }).getByRole("listitem").filter({
        hasText: user.name,
      }),
    ).toBeVisible();
    await expect(memberButton(vikram)).toHaveAccessibleName("2 members");

    // AC-14 (5): the requester's page follows membership.changed.
    await expect(page.getByText(secret)).toBeVisible({ timeout: 5_000 });
    const composer = page.getByRole("textbox", { name: `Message #${channel.name}` });
    await expect(composer).toBeEnabled();
    await expect(page.getByRole("button", { name: "Request pending" })).toHaveCount(0);
    await expectSameDocument(page);
    const reply = `Thanks for having me ${Date.now()}`;
    await composer.fill(reply);
    await composer.press("Enter");
    await expect(page.locator("li", { hasText: reply }).getByText("Not sent")).toHaveCount(0);
    await expect(vikram.getByText(reply)).toBeVisible({ timeout: 5_000 });
  });

  test(`AC-33 · decline removes the request from the list, and the requester's open page shows "Your request wasn't approved"`, async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const { user, page } = await requesterPage(browser, "Turned");
    await page.goto(channelPath(channel.id));
    await page.getByRole("button", { name: "Request to join" }).click();
    await expect(page.getByRole("button", { name: "Request pending" })).toBeDisabled();
    await expect(page.locator('[data-user-realtime="joined"]')).toBeVisible();
    await markDocument(page);

    await vikram.goto(channelPath(channel.id));
    const dialog = await openMembers(vikram, channel.name);
    await dialog.getByRole("button", { name: `Decline ${user.name}` }).click();
    await expect(dialog.getByText(`Declined ${user.name}`)).toBeVisible();
    await expect(dialog.getByRole("list", { name: "Join requests" })).toHaveCount(0);
    await expect(
      dialog.getByRole("list", { name: "Members" }).getByRole("listitem").filter({
        hasText: user.name,
      }),
    ).toHaveCount(0);

    await expect(page.getByText(/Your request wasn't approved/)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("button", { name: /Request/ })).toHaveCount(0);
    await expectSameDocument(page);
  });

  test("AC-34 · an expired request isn't listed and isn't counted", async ({ browser }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const { page } = await requesterPage(browser, "Stale");
    await page.goto(channelPath(channel.id));
    const id = await requestToJoin(page, channel.id);
    backdate(id, "expires_at", 1);

    await vikram.goto(channelPath(channel.id));
    await expect(memberButton(vikram)).toHaveAccessibleName("1 member");
    const dialog = await openMembers(vikram, channel.name);
    await expect(dialog.getByRole("list", { name: "Members" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /^Requests/ })).toHaveCount(0);
    // Deciding it anyway answers 410 (AC-34).
    expect((await api(vikram, `/api/join-requests/${id}/approve`)).status()).toBe(410);
  });

  test("AC-33 · a guest member sees no Requests section and no count; a member does", async ({
    browser,
  }) => {
    const { user, page } = await requesterPage(browser, "Visitor");
    await page.goto(channelPath(PROJECT_X));
    const id = await requestToJoin(page, PROJECT_X);

    const meera = await seedPage(browser, "meera@acme.test");
    await meera.goto(channelPath(PROJECT_X));
    await expect(memberButton(meera)).toHaveAccessibleName(/^\d+ members$/);
    const dialog = await openMembers(meera, "project-x");
    await expect(dialog.getByRole("list", { name: "Members" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /^Requests/ })).toHaveCount(0);
    await expect(dialog.getByText(user.name)).toHaveCount(0);

    const priya = await seedPage(browser, "priya@acme.test");
    await priya.goto(channelPath(PROJECT_X));
    const own = await openMembers(priya, "project-x");
    await expect(
      own.getByRole("list", { name: "Join requests" }).getByRole("listitem").filter({
        hasText: user.name,
      }),
    ).toBeVisible();
    expect((await api(priya, `/api/join-requests/${id}/decline`)).status()).toBe(200); // tidy up
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-06 with the Requests section and the header count has no serious axe violations (${width} px)`, async ({
      browser,
    }) => {
      const vikram = await seedPage(browser, "vikram@acme.test", width);
      const channel = await privateChannel(vikram);
      const { page } = await requesterPage(browser, "Axe");
      await page.goto(channelPath(channel.id));
      await requestToJoin(page, channel.id);

      await vikram.goto(channelPath(channel.id));
      await expect(memberButton(vikram)).toHaveAccessibleName("1 member, 1 join request");
      await expectNoSeriousA11yViolations(vikram);
      const dialog = await openMembers(vikram, channel.name);
      await expect(dialog.getByRole("heading", { name: "Requests (1)" })).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);
    });
  }
});
