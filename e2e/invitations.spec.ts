import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD, signIn } from "./support/auth";
import { latestMessageTo, linkIn } from "./support/mail";
import { frameGaps, watchFrame, watchNavigationsTo } from "./support/navigation";
import { ACME, createUser, sql, sqlValue, unique, type TestUser } from "./support/users";

// Slice 4 · SCR-12 Invite people and SCR-14 Accept invitation (docs/plans/slice-4.md §3 PR 6).
// Every invitee has a random address (plan §5 risk); seed users are never invited, so the
// "Vikram" of AC-38 is a fresh Acme member and the seed's last workspaces never change. Users
// made here never carry a seed user's name: other specs search people by those names.

const ARJUN = "arjun@acme.test";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";
const EXPIRED = "This invitation has expired. Ask an admin to resend it.";

const inviteeEmail = (prefix: string) => `${unique(prefix).toLowerCase()}@example.test`;

/** Creates an invitation through the API as whoever is signed in on `page`. */
async function invite(
  page: Page,
  workspaceId: string,
  body: { email: string; role: "member" | "guest"; channelIds?: string[] },
) {
  const origin = new URL(page.url()).origin;
  const response = await page.request.post(`/api/workspaces/${workspaceId}/invitations`, {
    headers: { origin },
    data: body,
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; emailSent: boolean };
}

/** The /invite/ link from the latest email to `email`, skipping `except` (an older link). */
async function inviteLink(email: string, except?: string) {
  await expect
    .poll(async () => linkIn(await latestMessageTo(email), "/invite/"), { timeout: 15_000 })
    .not.toBe(except ?? "");
  return linkIn(await latestMessageTo(email), "/invite/");
}

async function openInviteDialog(page: Page) {
  await page.getByRole("complementary").getByRole("link", { name: "Invite people" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite people" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function addEmail(page: Page, email: string) {
  const field = page.getByLabel("Email addresses");
  await field.fill(email);
  await field.press("Enter");
}

/** Fills SCR-14's new-account form and joins. */
async function joinAsNewAccount(page: Page, name: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Join workspace" }).click();
}

async function signedOutPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  return context.newPage();
}

/** A workspace whose only admin is `owner`; returns its id. */
function workspaceOwnedBy(owner: TestUser, name: string) {
  const id = crypto.randomUUID();
  sql(`
    insert into public.workspace (id, name, created_by) values ('${id}', '${name}', '${owner.id}');
    insert into public.workspace_member (workspace_id, user_id, role) values ('${id}', '${owner.id}', 'admin');
    update public.profile set last_workspace_id = '${id}' where id = '${owner.id}';`);
  return id;
}

test.describe("invitations @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test("AC-28 · Arjun invites a new member; the invitee opens the emailed link, sets name and password and lands in Acme", async ({
    page,
    browser,
  }) => {
    const email = inviteeEmail("newbie");
    await signIn(page, ARJUN);
    const dialog = await openInviteDialog(page);
    await expect(page).toHaveURL(new RegExp(`/w/${ACME}/invite$`));
    await expect(dialog.getByRole("radio", { name: "Member" })).toBeChecked();

    await addEmail(page, email);
    await expect(dialog.getByRole("listitem").filter({ hasText: email })).toBeVisible();
    await dialog.getByRole("button", { name: "Send invites" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Invitation sent" })).toBeVisible();

    const pending = dialog.getByRole("list", { name: "Pending invitations" });
    const row = pending.getByRole("listitem").filter({ hasText: email });
    await expect(row).toContainText("Member");
    await expect(row).toContainText("Expires");

    const invitee = await signedOutPage(browser);
    await invitee.goto(await inviteLink(email));
    await expect(invitee.getByRole("heading", { name: /Acme/ })).toBeVisible();
    await expect(invitee.getByText("You've been invited as a member")).toBeVisible();
    await joinAsNewAccount(invitee, unique("Newbie "));
    await expect(invitee).toHaveURL(new RegExp(`/w/${ACME}(/c/${GENERAL})?$`));
    await invitee.context().close();
  });

  test('AC-29 · choosing Guest disables "Send invites" until a channel is picked', async ({
    page,
  }) => {
    await signIn(page, ARJUN);
    const dialog = await openInviteDialog(page);
    await addEmail(page, inviteeEmail("guest"));

    const send = dialog.getByRole("button", { name: "Send invites" });
    await expect(send).toBeEnabled();
    await dialog.getByRole("radio", { name: "Guest" }).check();
    await expect(send).toBeDisabled();
    await expect(dialog.getByText("Pick at least one channel for a guest.")).toBeVisible();

    await dialog.getByRole("checkbox", { name: "general" }).check();
    await expect(send).toBeEnabled();
  });

  test("AC-28 c1 · closing Invite people returns to the conversation without a blank frame", async ({
    page,
  }) => {
    await signIn(page, ARJUN);
    await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();
    const dialog = await openInviteDialog(page);
    const home = watchNavigationsTo(page, `/w/${ACME}`);
    await watchFrame(page);

    await dialog.getByRole("button", { name: "Close" }).click();

    // Back in the channel Arjun came from, in one navigation: never through /w/:id, whose
    // redirect() makes Next.js render nothing in the page's place until the channel arrives.
    await expect(page).toHaveURL(new RegExp(`/w/${ACME}/c/${GENERAL}$`));
    await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(home()).toEqual([]);
    expect(await frameGaps(page)).toBe(0);
  });

  test("AC-28 c2 · closing Invite people opened by its address goes straight to #general", async ({
    page,
  }) => {
    await signIn(page, ARJUN);
    await page.goto(`/w/${ACME}/invite`);
    const dialog = page.getByRole("dialog", { name: "Invite people" });
    await expect(dialog).toBeVisible();
    const home = watchNavigationsTo(page, `/w/${ACME}`);
    await watchFrame(page);

    await dialog.getByRole("button", { name: "Close" }).click();

    await expect(page).toHaveURL(new RegExp(`/w/${ACME}/c/${GENERAL}$`));
    await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();
    expect(home()).toEqual([]);
    expect(await frameGaps(page)).toBe(0);
  });

  test('AC-09 · an invited guest lands with only #project-x in the sidebar, no Browse and no "+"', async ({
    page,
    browser,
  }) => {
    const email = inviteeEmail("visitor");
    await signIn(page, ARJUN);
    await invite(page, ACME, { email, role: "guest", channelIds: [PROJECT_X] });

    const guest = await signedOutPage(browser);
    await guest.goto(await inviteLink(email));
    await expect(guest.getByText("You've been invited as a guest")).toBeVisible();
    await joinAsNewAccount(guest, unique("Visitor "));

    await expect(guest).toHaveURL(new RegExp(`/w/${ACME}/c/${PROJECT_X}$`));
    const sidebar = guest.getByRole("complementary");
    await expect(sidebar.getByRole("listitem")).toHaveCount(1);
    await expect(sidebar.getByRole("link", { name: /project-x/ })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Browse channels" })).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Create a channel" })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Invite people" })).toHaveCount(0);
    await guest.context().close();
  });

  test("AC-30 · an expired invitation shows the expired text; Arjun resends it and the new link works", async ({
    page,
    browser,
  }) => {
    const email = inviteeEmail("late");
    await signIn(page, ARJUN);
    const { id } = await invite(page, ACME, { email, role: "member" });
    const oldLink = await inviteLink(email);
    sql(`update public.invitation set expires_at = now() - interval '1 minute' where id = '${id}'`);

    const invitee = await signedOutPage(browser);
    await invitee.goto(oldLink);
    await expect(invitee.getByText(EXPIRED)).toBeVisible();
    await expect(invitee.getByRole("button", { name: "Join workspace" })).toHaveCount(0);

    const dialog = await openInviteDialog(page);
    const row = dialog
      .getByRole("list", { name: "Pending invitations" })
      .getByRole("listitem")
      .filter({ hasText: email });
    await expect(row).toContainText("Expired");
    await row.getByRole("button", { name: "Resend" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Invitation sent" })).toBeVisible();
    await expect(row).not.toContainText("Expired");

    const newLink = await inviteLink(email, oldLink);
    await invitee.goto(newLink);
    await joinAsNewAccount(invitee, unique("Late "));
    await expect(invitee).toHaveURL(new RegExp(`/w/${ACME}(/c/${GENERAL})?$`));
    await invitee.context().close();
  });

  test("AC-38 · Vikram, invited to a second workspace, signs in to accept and still has one account", async ({
    page,
    browser,
  }) => {
    // Named apart from the seed's Vikram so members.spec.ts's "Vikram" searches find only him.
    const vikram = createUser("Returner", ACME);
    const owner = createUser("Owner");
    const globex = workspaceOwnedBy(owner, unique("Globex "));

    // The owner invites Vikram through the API (signed in on their own page).
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${globex}$`));
    await invite(page, globex, { email: vikram.email, role: "member" });

    const invitee = await signedOutPage(browser);
    await invitee.goto(await inviteLink(vikram.email));
    await expect(invitee.getByRole("heading", { name: /Globex/ })).toBeVisible();
    await expect(invitee.getByLabel("Your name")).toHaveCount(0);
    await expect(invitee.getByLabel("Password")).toHaveCount(0);
    await invitee.getByRole("link", { name: "Sign in to accept" }).click();

    await expect(invitee).toHaveURL(/\/sign-in\?next=/);
    await invitee.getByLabel("Email").fill(vikram.email);
    await invitee.getByLabel("Password").fill(SEED_PASSWORD);
    await invitee.getByRole("button", { name: "Sign in" }).click();
    await expect(invitee).toHaveURL(/\/invite\//);
    await invitee.getByRole("button", { name: "Join workspace" }).click();
    await expect(invitee).toHaveURL(new RegExp(`/w/${globex}$`));

    expect(sqlValue(`select count(*) from auth.users where email = '${vikram.email}'`)).toBe("1");
    expect(
      sqlValue(
        `select count(*) from public.workspace_member where user_id = '${vikram.id}' and workspace_id in ('${ACME}', '${globex}')`,
      ),
    ).toBe("2");
    await invitee.context().close();
  });

  test('AC-28 · Priya (member) and Meera (guest) see no "Invite people"', async ({ page }) => {
    for (const email of ["priya@acme.test", "meera@acme.test"]) {
      await signIn(page, email);
      await expect(page.getByRole("complementary")).toBeVisible();
      await expect(page.getByRole("link", { name: "Invite people" })).toHaveCount(0);

      // The page itself is admin only: a direct visit goes back to the workspace.
      await page.goto(`/w/${ACME}/invite`);
      await expect(page).not.toHaveURL(/\/invite$/);
      await expect(page.getByRole("dialog", { name: "Invite people" })).toHaveCount(0);

      const origin = new URL(page.url()).origin;
      expect((await page.request.post("/api/auth/sign-out", { headers: { origin } })).ok()).toBe(
        true,
      );
    }
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-12 default, guest, error and sent (${width} px)`, async ({ page }) => {
      await signIn(page, ARJUN);
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/w/${ACME}/invite`);
      const dialog = page.getByRole("dialog", { name: "Invite people" });
      await expect(dialog).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await addEmail(page, inviteeEmail("axe"));
      await dialog.getByRole("radio", { name: "Guest" }).check();
      await expect(dialog.getByText("Pick at least one channel for a guest.")).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      // Error: an invalid email and an existing member, each with its own inline message.
      await dialog.getByRole("radio", { name: "Member" }).check();
      await dialog.getByRole("button", { name: /^Remove / }).click();
      await addEmail(page, "not-an-email");
      await expect(dialog.getByText("Enter a valid email")).toBeVisible();
      await dialog.getByRole("button", { name: "Remove not-an-email" }).click();
      await addEmail(page, "priya@acme.test");
      await dialog.getByRole("button", { name: "Send invites" }).click();
      await expect(
        dialog.getByRole("listitem").filter({ hasText: "priya@acme.test" }),
      ).toContainText("Already a member");
      await expectNoSeriousA11yViolations(page);

      await dialog.getByRole("button", { name: "Remove priya@acme.test" }).click();
      await addEmail(page, inviteeEmail("axe"));
      await dialog.getByRole("button", { name: "Send invites" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Invitation sent" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });

    test(`a11y · SCR-14 default, existing account, expired and invalid (${width} px)`, async ({
      page,
      browser,
    }) => {
      await signIn(page, ARJUN);
      const fresh = inviteeEmail("axe");
      await invite(page, ACME, { email: fresh, role: "member" });
      // An account with no workspace yet, so the invitation isn't refused as already_member.
      const existing = createUser("Axe");
      await invite(page, ACME, { email: existing.email, role: "member" });
      const expiredEmail = inviteeEmail("axe");
      const { id: expiring } = await invite(page, ACME, { email: expiredEmail, role: "member" });
      const expiredLink = await inviteLink(expiredEmail);
      sql(
        `update public.invitation set expires_at = now() - interval '1 minute' where id = '${expiring}'`,
      );

      const visitor = await browser.newContext({ viewport: { width, height: 800 } });
      const view = await visitor.newPage();

      await view.goto(await inviteLink(fresh));
      await expect(view.getByRole("button", { name: "Join workspace" })).toBeVisible();
      await expectNoSeriousA11yViolations(view);

      await view.goto(await inviteLink(existing.email));
      await expect(view.getByRole("link", { name: "Sign in to accept" })).toBeVisible();
      await expectNoSeriousA11yViolations(view);

      await view.goto(expiredLink);
      await expect(view.getByText(EXPIRED)).toBeVisible();
      await expectNoSeriousA11yViolations(view);

      await view.goto("/invite/not-a-real-token");
      await expect(view.getByRole("link", { name: "Sign in" })).toBeVisible();
      await expect(
        view.getByRole("heading", { name: "This invitation link isn't valid" }),
      ).toBeVisible();
      await expectNoSeriousA11yViolations(view);
      await visitor.close();
    });
  }
});
