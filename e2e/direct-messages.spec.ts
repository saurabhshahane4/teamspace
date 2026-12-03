import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn } from "./support/auth";
import { frameGaps, watchFrame } from "./support/navigation";
import {
  api,
  addMember,
  channelPath,
  live,
  postMessage,
  stamp,
  userWithChannels,
  WORKSPACE,
} from "./support/polish";
import { createUser, type TestUser } from "./support/users";
import { signInAs } from "./support/join-requests";
import { openSidebar } from "./support/mobile";

// Slice 9 · direct messages (docs/plans/slice-9.md §3.4; AC-42 to AC-45). Each test makes its own
// users: the seed users share the posting rate limit and read state across workers.

/** SCR-09 names the list after the people: "Messages in Priya" (a channel is "Messages in #name"). */
const list = (page: Page) => page.getByRole("region", { name: /^Messages in / });
const row = (page: Page, text: string) =>
  list(page).locator("[data-message-id]", { hasText: text });
const dmNav = (page: Page) => page.getByRole("navigation", { name: "Direct messages" }).first();
const dmLink = (page: Page, name: string) => dmNav(page).getByRole("link", { name });
// The sidebar list's button (first in the page); on a phone's Home tab a floating one is there too (AC-111).
const newMessage = (page: Page) => page.getByRole("button", { name: "New message" }).first();
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });

/** A page of a user made for the test, signed in. */
async function userPage(browser: Browser, prefix: string, width = 1280) {
  const user = createUser(prefix, WORKSPACE);
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await context.newPage();
  await signInAs(page, user.email);
  return { user, page };
}

/** A made user on a channel page of their own (so the sidebar is live), with `count` private channels. */
async function livePage(browser: Browser, prefix: string) {
  const { user, page, channels } = await userWithChannels(browser, prefix, 1);
  await page.goto(channelPath(channels[0].id));
  await live(page);
  return { user: user as TestUser, page, channel: channels[0] };
}

/** Types in the "To" field and picks the person from the list. */
async function choose(page: Page, name: string) {
  const to = dialog(page, "New message").getByRole("combobox", { name: "To" });
  await to.fill(name);
  await dialog(page, "New message").getByRole("option", { name }).click();
}

test.describe("direct messages @smoke", () => {
  test("AC-42 · New message starts a one-to-one, it arrives live for the other person, and starting again opens the same one", async ({
    browser,
  }) => {
    const a = await userPage(browser, "dma");
    const b = await livePage(browser, "dmb");

    await newMessage(a.page).click();
    await choose(a.page, b.user.name);
    await dialog(a.page, "New message")
      .getByRole("button", { name: "Message", exact: true })
      .click();
    await expect(a.page).toHaveURL(/\/w\/[0-9a-f-]+\/c\/[0-9a-f-]+$/);
    const conversation = a.page.url();
    await expect(a.page.getByRole("heading", { level: 1 })).toHaveText(b.user.name);
    await live(a.page);

    // B's sidebar gains the conversation without a reload (membership.changed).
    await expect(dmLink(b.page, a.user.name)).toBeVisible({
      timeout: 10_000,
    });

    // A message to B raises B's unread count in the Direct messages section, live (AC-26).
    const first = `hello ${stamp()}`;
    await a.page.getByLabel(`Message ${b.user.name}`).fill(first);
    await a.page.getByRole("button", { name: "Send" }).click();
    await expect(row(a.page, first)).toBeVisible();
    const link = dmLink(b.page, a.user.name);
    await expect(link).toHaveAttribute("data-unread", "true", { timeout: 5_000 });
    await expect(link.locator("[data-unread-badge]")).toHaveText(/1/);

    // B opens it: the message is there, the count clears, and a reply reaches A live.
    await link.click();
    await live(b.page);
    await expect(row(b.page, first)).toBeVisible();
    await expect(link).not.toHaveAttribute("data-unread", "true");
    const reply = `hi back ${stamp()}`;
    await b.page.getByLabel(`Message ${a.user.name}`).fill(reply);
    await b.page.getByRole("button", { name: "Send" }).click();
    await expect(row(a.page, reply)).toBeVisible({ timeout: 5_000 });

    // Starting again with the same person opens the existing conversation (AC-42).
    await a.page.goto(`/w/${WORKSPACE}`);
    await newMessage(a.page).click();
    await choose(a.page, b.user.name);
    await dialog(a.page, "New message")
      .getByRole("button", { name: "Message", exact: true })
      .click();
    await expect(a.page).toHaveURL(conversation);
    await expect(row(a.page, first)).toBeVisible();
  });

  test("AC-42 · Message on a person's profile card starts the one-to-one, and the same button opens it again", async ({
    browser,
  }) => {
    // Slice 13 replaced the members list's own Message button with the profile card (Q-S13-9): the
    // list's name opens the card, and the card's Message button is the same action.
    const a = await livePage(browser, "dmu");
    const b = createUser("dmv", WORKSPACE);
    await addMember(a.page, a.channel.id, b.id);
    const open = async () => {
      await a.page.goto(channelPath(a.channel.id));
      await live(a.page);
      await a.page.getByRole("button", { name: "2 members" }).click();
      await a.page
        .getByRole("list", { name: "Members" })
        .getByRole("button", { name: b.name })
        .click();
      await a.page
        .getByRole("dialog", { name: b.name })
        .getByRole("button", { name: "Message", exact: true })
        .click();
      await expect(a.page.getByRole("heading", { level: 1 })).toHaveText(b.name);
      return a.page.url();
    };
    const first = await open();
    expect(first).not.toContain(a.channel.id);
    expect(await open()).toBe(first);
    // Not offered for yourself.
    await a.page.goto(channelPath(a.channel.id));
    await a.page.getByRole("button", { name: "2 members" }).click();
    await a.page
      .getByRole("list", { name: "Members" })
      .getByRole("button", { name: a.user.name })
      .click();
    const own = a.page.getByRole("dialog", { name: a.user.name });
    await expect(own).toBeVisible();
    await expect(own.getByRole("button", { name: "Message", exact: true })).toHaveCount(0);
  });

  test("AC-45 · mentions in a DM raise the badge in the section, and only participants can be mentioned", async ({
    browser,
  }) => {
    const a = await userPage(browser, "dmm");
    const b = await livePage(browser, "dmn");
    const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, { userIds: [b.user.id] });
    expect(started.status()).toBe(201);
    const dm = (await started.json()) as { id: string };
    await expect(dmLink(b.page, a.user.name)).toBeVisible({ timeout: 10_000 });

    await postMessage(a.page, dm.id, `hey <@${b.user.id}> look`);
    const link = dmLink(b.page, a.user.name);
    await expect(link.locator("[data-mention-badge]")).toHaveText(/1/, { timeout: 5_000 });

    // The mention menu in the DM offers its participants only.
    await a.page.goto(channelPath(dm.id));
    await live(a.page);
    await a.page.getByLabel(`Message ${b.user.name}`).fill("@");
    await expect(a.page.getByRole("listbox")).toContainText(b.user.name);
    await expect(a.page.getByRole("listbox")).not.toContainText("Arjun");
  });

  test("AC-43 c1 · a group is started from the dialog, people are added up to 8 and a participant can leave without a blank frame", async ({
    browser,
  }) => {
    const a = await userPage(browser, "dmg");
    const [b, c, d] = [
      createUser("dmh", WORKSPACE),
      createUser("dmi", WORKSPACE),
      createUser("dmj", WORKSPACE),
    ];

    await newMessage(a.page).click();
    await choose(a.page, b.name);
    await choose(a.page, c.name);
    await expect(
      dialog(a.page, "New message").getByRole("button", { name: `Remove ${b.name}` }),
    ).toBeVisible();
    await dialog(a.page, "New message").getByRole("button", { name: "Start group" }).click();
    await expect(a.page).toHaveURL(/\/c\/[0-9a-f-]+$/);
    await live(a.page);
    await expect(a.page.getByRole("heading", { level: 1 })).toContainText(b.name);
    const group = a.page.url();

    // Add D from the participants dialog.
    await a.page.getByRole("button", { name: "3 people" }).click();
    const people = dialog(a.page, "Participants");
    await expect(people.getByRole("list", { name: "People" }).getByRole("listitem")).toHaveCount(3);
    await people.getByRole("button", { name: "Add people" }).click();
    await expect(people).toContainText("They'll see earlier messages.");
    await people.getByRole("combobox", { name: "To" }).fill(d.name);
    await people.getByRole("option", { name: d.name }).click();
    await people.getByRole("button", { name: "Add", exact: true }).click();
    await expect(a.page.getByRole("button", { name: "4 people" })).toBeVisible();
    await a.page.keyboard.press("Escape");

    // D opens it, sees the conversation, and leaves; A's header follows live (participants.changed).
    const context = await browser.newContext();
    const dPage = await context.newPage();
    await signInAs(dPage, d.email);
    await dPage.goto(group);
    await live(dPage);
    await expect(dPage.getByRole("heading", { level: 1 })).toContainText(a.user.name);
    await dPage.getByRole("button", { name: "4 people" }).click();
    await dialog(dPage, "Participants").getByRole("button", { name: "Leave conversation" }).click();
    await watchFrame(dPage);
    await dialog(dPage, "Participants").getByRole("button", { name: "Leave", exact: true }).click();
    // D is in no channel: one navigation to /w/:id, which renders the empty state itself (AC-10).
    await expect(dPage).toHaveURL(new RegExp(`/w/${WORKSPACE}$`), { timeout: 10_000 });
    await expect(
      dPage.getByRole("main").getByRole("heading", { name: "You're not in any channels yet" }),
    ).toBeVisible();
    expect(await frameGaps(dPage)).toBe(0);
    await expect(a.page.getByRole("button", { name: "3 people" })).toBeVisible({ timeout: 5_000 });
    // It stays for the others.
    await expect(list(a.page)).toBeVisible();
  });

  test("AC-44 · the dialog offers a guest only people they share a channel with, and never a guest a member doesn't share with", async ({
    browser,
  }) => {
    // Meera (guest) shares #project-x with Priya (and whoever else other tests put there), but
    // nothing with Vikram or Arjun, so they are never offered.
    const context = await browser.newContext();
    const meera = await context.newPage();
    await signIn(meera, "meera@acme.test");
    await newMessage(meera).click();
    const to = dialog(meera, "New message").getByRole("combobox", { name: "To" });
    await to.fill("");
    await to.press("ArrowDown");
    const options = dialog(meera, "New message").getByRole("option");
    await expect(options.filter({ hasText: "Priya" })).toHaveCount(1);
    await expect(options.filter({ hasText: /Vikram|Arjun/ })).toHaveCount(0);
    await to.fill("Vikram");
    await expect(dialog(meera, "New message")).toContainText("No one by that name");

    // A member of the workspace who shares no channel with Meera can't find her.
    const b = await userPage(browser, "dmk");
    await newMessage(b.page).click();
    await dialog(b.page, "New message").getByRole("combobox", { name: "To" }).fill("Meera");
    await expect(dialog(b.page, "New message")).toContainText("No one by that name");
  });

  test("AC-45 · an admin who isn't a participant gets Not found by URL: no name, no messages, no Join", async ({
    browser,
  }) => {
    const a = await userPage(browser, "dmo");
    const b = createUser("dmp", WORKSPACE);
    const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, { userIds: [b.id] });
    const dm = (await started.json()) as { id: string };
    const secret = `private words ${stamp()}`;
    await postMessage(a.page, dm.id, secret);

    const context = await browser.newContext();
    const arjun = await context.newPage();
    await signIn(arjun, "arjun@acme.test");
    await arjun.goto(channelPath(dm.id));
    await expect(arjun.getByText("This channel doesn't exist or you can't see it")).toBeVisible();
    await expect(arjun.getByRole("button", { name: /join/i })).toHaveCount(0);
    await expect(arjun.getByText(secret)).toHaveCount(0);
    await expect(arjun.getByText(a.user.name)).toHaveCount(0);
    expect(await arjun.content()).not.toContain(secret);
    // Not in his sidebar either.
    await expect(dmNav(arjun).getByRole("link", { name: a.user.name })).toHaveCount(0);
    // And a direct API call is refused the same way.
    const attempt = await api(arjun, `/api/channels/${dm.id}/messages`, {
      body: "admin override?",
      clientMsgId: crypto.randomUUID(),
    });
    expect(attempt.status()).toBe(404);
  });

  for (const width of [360, 1280]) {
    test(`NFR-06 · the New message dialog, a DM and the participants dialog have no serious axe violations at ${width} px`, async ({
      browser,
    }) => {
      const a = await userPage(browser, "dmq", width);
      const b = createUser("dmr", WORKSPACE);
      const c = createUser("dms", WORKSPACE);
      const started = await api(a.page, `/api/workspaces/${WORKSPACE}/dms`, {
        userIds: [b.id, c.id],
      });
      const dm = (await started.json()) as { id: string };
      await postMessage(a.page, dm.id, `axe ${stamp()}`);

      // The New message dialog, with someone chosen.
      await a.page.goto(`/w/${WORKSPACE}`);
      // AC-103: below `desktop` the sidebar (and its New message button) is in the drawer.
      await openSidebar(a.page);
      await newMessage(a.page).click();
      await dialog(a.page, "New message").getByRole("combobox", { name: "To" }).fill(b.name);
      await expect(
        dialog(a.page, "New message").getByRole("option", { name: b.name }),
      ).toBeVisible();
      await expectNoSeriousA11yViolations(a.page);
      await a.page.keyboard.press("Escape");

      // The conversation, and its participants dialog.
      await a.page.goto(channelPath(dm.id));
      await live(a.page);
      await expectNoSeriousA11yViolations(a.page);
      await a.page.getByRole("button", { name: "3 people" }).click();
      await expect(dialog(a.page, "Participants")).toBeVisible();
      await expectNoSeriousA11yViolations(a.page);
    });
  }
});
