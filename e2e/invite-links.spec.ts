import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD } from "./support/auth";
import { api, channelPath, privateChannel, requesterPage, seedPage } from "./support/join-requests";
import { unique } from "./support/users";

// Slice 15 · invite links: SCR-06 "Invite link" and SCR-18 Join by invite link (docs/plans/slice-15.md
// §3.4; AC-73 to AC-77). Every channel is the test's own private channel made by Arjun, and every
// person who joins is made for the test, so the seed's memberships never change.

const ARJUN = "arjun@acme.test";

/** A link to `channelId` made through the API as Arjun; returns its id and URL path. */
async function linkFor(arjun: Page, channelId: string, body: Record<string, unknown> = {}) {
  const response = await api(arjun, `/api/channels/${channelId}/invite-links`, body);
  expect(response.status()).toBe(201);
  const { link, url } = (await response.json()) as { link: { id: string }; url: string };
  return { id: link.id, path: new URL(url).pathname };
}

async function signedOutPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  return context.newPage();
}

test.describe("invite links @smoke", () => {
  test("AC-73 c4 · Arjun creates a link in the channel's settings and copies it", async ({
    browser,
  }) => {
    const arjun = await seedPage(browser, ARJUN);
    await arjun.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const channel = await privateChannel(arjun);
    await arjun.goto(channelPath(channel.id));

    await arjun
      .locator("main header")
      .getByRole("button", { name: /^\d+ members?/ })
      .click();
    const dialog = arjun.getByRole("dialog", { name: `#${channel.name}` });
    await dialog.getByRole("tab", { name: "Settings" }).click();
    const section = dialog.getByRole("region", { name: "Invite link" });
    await expect(section.getByText("No active links.")).toBeVisible();
    await section.getByLabel("Limit uses (optional)").fill("5");
    await section.getByRole("button", { name: "Create link" }).click();

    const field = section.getByLabel("New invite link");
    await expect(field).toHaveValue(/\/join\/[A-Za-z0-9_-]{43}$/);
    await expect(section.getByText("Copy this link now. It won't be shown again.")).toBeVisible();
    await expect(
      section.getByRole("list", { name: "Active invite links" }).getByRole("listitem"),
    ).toHaveText([/^Guest · 0 of 5 uses · Expires .+ · Created by Arjun/]);
    await section.getByRole("button", { name: "Copy" }).click();
    await expect(section.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await arjun.evaluate(() => navigator.clipboard.readText())).toBe(
      await field.inputValue(),
    );
    await expectNoSeriousA11yViolations(arjun);
  });

  test("AC-75 c4 · a member opens the link and lands in the private channel, no request needed", async ({
    browser,
  }) => {
    const arjun = await seedPage(browser, ARJUN);
    const channel = await privateChannel(arjun);
    const { path } = await linkFor(arjun, channel.id);
    const { page } = await requesterPage(browser, "Linkee");

    await page.goto(path);
    await expect(page.getByRole("heading", { name: channel.name })).toBeVisible();
    await expect(page.getByLabel("Private channel")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole("button", { name: `Join #${channel.name}` }).click();

    await expect(page).toHaveURL(channelPath(channel.id));
    await expect(page.getByRole("textbox", { name: `Message #${channel.name}` })).toBeEnabled();
  });
});

test.describe("invite links", () => {
  test("AC-76 c5 · a newcomer signs up on the link page and lands in the channel as a guest, with no email", async ({
    browser,
  }) => {
    const arjun = await seedPage(browser, ARJUN);
    const channel = await privateChannel(arjun);
    const { path } = await linkFor(arjun, channel.id, { role: "guest" });
    const email = `${unique("linknew").toLowerCase()}@example.test`;
    const page = await signedOutPage(browser);

    await page.goto(path);
    await expect(
      page.getByText("You'll join as a guest: you'll only see this channel."),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "New to Acme?" })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.getByLabel("Your name").fill("Link Newcomer");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: `Join #${channel.name}` }).click();

    await expect(page).toHaveURL(channelPath(channel.id));
    const sidebar = page.getByRole("navigation", { name: "Channels" }).first();
    await expect(sidebar.getByRole("link", { name: new RegExp(channel.name) })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: /general/ })).toHaveCount(0);
  });

  test("AC-76 c5 · an email that already has an account is told to sign in", async ({
    browser,
  }) => {
    const arjun = await seedPage(browser, ARJUN);
    const channel = await privateChannel(arjun);
    const { path } = await linkFor(arjun, channel.id);
    const page = await signedOutPage(browser);

    await page.goto(path);
    await page.getByLabel("Your name").fill("Someone");
    await page.getByLabel("Email").fill("priya@acme.test");
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: `Join #${channel.name}` }).click();

    await expect(
      page.getByText("An account with this email already exists. Sign in to join."),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in to join" })).toBeVisible();
  });

  test('AC-77 c4 · a revoked link shows "This invite link isn\'t valid" and no names', async ({
    browser,
  }) => {
    const arjun = await seedPage(browser, ARJUN);
    const channel = await privateChannel(arjun);
    const { id, path } = await linkFor(arjun, channel.id);
    expect((await api(arjun, `/api/invite-links/${id}/revoke`)).status()).toBe(204);
    const page = await signedOutPage(browser);

    await page.goto(path);

    await expect(page.getByRole("heading", { name: "This invite link isn't valid" })).toBeVisible();
    await expect(page.getByText(channel.name)).toHaveCount(0);
    await expect(page.getByText("Acme")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });
});
