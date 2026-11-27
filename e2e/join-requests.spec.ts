import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  api,
  backdate,
  channelPath,
  dateIn,
  pendingRequestId,
  privateChannel,
  requesterPage,
  requestToJoin,
  seedPage,
} from "./support/join-requests";

// Slice 7 PR 4 · SCR-04 for the requester: "Request to join", "Request pending" and "Your request
// wasn't approved" (docs/plans/slice-7.md §3 PR 4; screens.md SCR-04 "Request states in detail";
// AC-32, AC-33, AC-34). Each test has its own channel (Vikram's) and its own requester.

test.describe("join requests: requester @smoke", () => {
  test("AC-32 · a member opens a private channel's link, clicks Request to join and sees Request pending, also after a reload", async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const { page } = await requesterPage(browser, "Asker");

    await page.goto(channelPath(channel.id));
    await expect(page.getByRole("heading", { name: `#${channel.name}` })).toBeVisible();
    await expect(page.getByText(`You're not a member of #${channel.name}`)).toBeVisible();
    await page.getByRole("button", { name: "Request to join" }).click();

    const pending = page.getByRole("button", { name: "Request pending" });
    await expect(pending).toBeDisabled();
    await expect(page.getByText("A channel member needs to approve your request.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Request to join" })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("button", { name: "Request pending" })).toBeDisabled();
    // AC-32: at most one pending request per channel.
    const again = await api(page, `/api/channels/${channel.id}/join-requests`);
    expect(again.status()).toBe(409);
    expect((await again.json()).error.code).toBe("request_pending");
  });

  test(`AC-33 · a declined requester sees "Your request wasn't approved" with the date they can ask again`, async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const { page } = await requesterPage(browser, "Declined");
    await page.goto(channelPath(channel.id));
    const id = await requestToJoin(page, channel.id);
    expect((await api(vikram, `/api/join-requests/${id}/decline`)).status()).toBe(200);

    await page.reload(); // the next visit
    const date = await dateIn(page, 7);
    await expect(
      page.getByText(`Your request wasn't approved. You can ask again on ${date}.`),
    ).toBeVisible();
    await expect(page.getByText(`You're not a member of #${channel.name}`)).toBeVisible();
    await expect(page.getByRole("button", { name: /Request/ })).toHaveCount(0);
  });

  test('AC-33 · 7 days after the decline "Request to join" is back', async ({ browser }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const { page } = await requesterPage(browser, "Patient");
    await page.goto(channelPath(channel.id));
    const id = await requestToJoin(page, channel.id);
    expect((await api(vikram, `/api/join-requests/${id}/decline`)).status()).toBe(200);

    backdate(id, "decided_at", 8);
    await page.reload();
    await expect(page.getByText(/Your request wasn't approved/)).toHaveCount(0);
    await page.getByRole("button", { name: "Request to join" }).click();
    await expect(page.getByRole("button", { name: "Request pending" })).toBeDisabled();
  });

  test('AC-34 · after 14 days without a decision "Request to join" is back', async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);
    const { page } = await requesterPage(browser, "Waiting");
    await page.goto(channelPath(channel.id));
    const id = await requestToJoin(page, channel.id);
    await page.reload();
    await expect(page.getByRole("button", { name: "Request pending" })).toBeVisible();

    backdate(id, "expires_at", 1);
    await page.reload();
    await expect(page.getByRole("button", { name: "Request to join" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Request pending" })).toHaveCount(0);
  });

  test("AC-32 · an admin sees Join channel and a guest the not-found state, never Request to join", async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const channel = await privateChannel(vikram);

    const arjun = await seedPage(browser, "arjun@acme.test");
    await arjun.goto(channelPath(channel.id));
    await expect(arjun.getByRole("button", { name: "Join channel" })).toBeVisible();
    await expect(arjun.getByRole("button", { name: "Request to join" })).toHaveCount(0);

    const meera = await seedPage(browser, "meera@acme.test");
    await meera.goto(channelPath(channel.id));
    await expect(meera.getByText("This channel doesn't exist or you can't see it")).toBeVisible();
    await expect(meera.getByRole("button", { name: "Request to join" })).toHaveCount(0);
    await expect(meera.getByText(channel.name)).toHaveCount(0);
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-04 Request to join, Request pending and declined states have no serious axe violations (${width} px)`, async ({
      browser,
    }) => {
      const vikram = await seedPage(browser, "vikram@acme.test");
      const channel = await privateChannel(vikram);
      const { page } = await requesterPage(browser, "Axe", width);
      await page.goto(channelPath(channel.id));
      await expect(page.getByRole("button", { name: "Request to join" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await page.getByRole("button", { name: "Request to join" }).click();
      await expect(page.getByRole("button", { name: "Request pending" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      const id = pendingRequestId(channel.id);
      expect((await api(vikram, `/api/join-requests/${id}/decline`)).status()).toBe(200);
      await page.reload();
      await expect(page.getByText(/Your request wasn't approved/)).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }
});
