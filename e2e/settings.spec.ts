import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { SEED_PASSWORD } from "./support/auth";
import { api, signInAs } from "./support/join-requests";
import { watchNavigationsTo } from "./support/navigation";
import { live, postMessage, row } from "./support/polish";
import { createUser, sql, sqlValue, type TestUser } from "./support/users";

// Slice 14 · settings (docs/plans/slice-14.md §3.4; AC-65 to AC-72). Every test makes its own
// workspace with its own people, so roles, deactivations and passwords never touch the seed, and
// each test signs in only the browsers it needs (local Auth allows 30 sign-ins per 5 minutes).

interface Team {
  ws: string;
  name: string;
  channelId: string;
  channelName: string;
  admin: TestUser;
  member: TestUser;
}

function makeTeam(prefix: string): Team {
  const ws = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  const channelName = `team-${crypto.randomUUID().slice(0, 8)}`;
  const admin = createUser(`${prefix}Admin`);
  const member = createUser(`${prefix}Member`);
  const name = `Team ${prefix}`;
  sql(`
    insert into public.workspace (id, name, created_by) values ('${ws}', '${name}', '${admin.id}');
    insert into public.workspace_member (workspace_id, user_id, role)
      values ('${ws}', '${admin.id}', 'admin'), ('${ws}', '${member.id}', 'member');
    update public.profile set last_workspace_id = '${ws}' where id in ('${admin.id}', '${member.id}');
    insert into public.channel (id, workspace_id, name, visibility, created_by)
      values ('${channelId}', '${ws}', '${channelName}', 'public', '${admin.id}');
    insert into public.channel_member (channel_id, user_id, workspace_id)
      values ('${channelId}', '${admin.id}', '${ws}'), ('${channelId}', '${member.id}', '${ws}');`);
  return { ws, name, channelId, channelName, admin, member };
}

async function signedIn(browser: Browser, user: TestUser, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  await signInAs(page, user.email);
  return page;
}

const settings = (team: Team, section = "") =>
  `/w/${team.ws}/settings${section ? `/${section}` : ""}`;
const sectionNav = (page: Page) => page.getByRole("navigation", { name: "Settings sections" });
const saved = (page: Page) => page.getByRole("status").filter({ hasText: "Saved" }).first();
const profileValue = (user: TestUser, column: string) =>
  sqlValue(`select coalesce(${column}::text, '') from public.profile where id = '${user.id}'`);

// A 1x1 PNG: the browser decodes it, the crop dialog draws it, the server sniffs it.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("settings: opening and layout @smoke", () => {
  test("AC-65 · the profile menu links to Settings, Ctrl+, opens it, and the sections match the role", async ({
    browser,
  }) => {
    const team = makeTeam("Open");
    const page = await signedIn(browser, team.admin);
    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(page);

    await page.getByRole("button", { name: /^Profile and status/ }).click();
    const menu = page.getByRole("dialog", { name: "Profile" });
    await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible(); // sign-out stays
    await menu.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(settings(team, "profile"));
    await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
    await expect(sectionNav(page).getByRole("link")).toHaveText([
      "Profile",
      "Notifications",
      "Appearance",
      "Account",
      "Workspace",
      "Members",
    ]);
    await expect(sectionNav(page).getByRole("link", { name: "Profile" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(page);
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+,");
    await expect(page).toHaveURL(new RegExp(`${settings(team)}(/profile)?$`));
    await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
  });

  test('AC-28 c3 · "Back to workspace" goes straight to the last conversation, never through /w/:id', async ({
    browser,
  }) => {
    const team = makeTeam("Back");
    const page = await signedIn(browser, team.admin);
    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(page);
    const home = watchNavigationsTo(page, `/w/${team.ws}`);

    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+,");
    await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
    await sectionNav(page).getByRole("link", { name: "Account" }).click();
    await expect(page).toHaveURL(settings(team, "account"));
    const back = page.getByRole("link", { name: "Back to workspace" });
    await expect(back).toHaveAttribute("href", `/w/${team.ws}/c/${team.channelId}`);
    await back.click();

    await expect(page).toHaveURL(`/w/${team.ws}/c/${team.channelId}`);
    await expect(page.getByRole("heading", { name: `#${team.channelName}` })).toBeVisible();
    expect(home()).toEqual([]);
  });

  test("AC-65 · Ctrl+, opens Settings from inside the composer, and the ? list names it", async ({
    browser,
  }) => {
    const team = makeTeam("Keys");
    const page = await signedIn(browser, team.member);
    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(page);
    await page.getByLabel(`Message #${team.channelName}`).press("Control+,");
    await expect(page).toHaveURL(new RegExp(`${settings(team)}(/profile)?$`));
    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(page);
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toContainText(
      "Open Settings",
    );
  });

  test("AC-65 · a member sees four sections, and the admin ones answer 404 without saying they exist (Q-S14-1)", async ({
    browser,
  }) => {
    const team = makeTeam("Member");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "profile"));
    await expect(sectionNav(page).getByRole("link")).toHaveText([
      "Profile",
      "Notifications",
      "Appearance",
      "Account",
    ]);
    for (const section of ["workspace", "members"]) {
      const response = await page.goto(settings(team, section));
      expect(response?.status(), section).toBe(404);
      await expect(
        page.getByRole("heading", { name: "This page doesn't exist or you can't see it." }),
      ).toBeVisible();
      await expect(page.getByText("Members").first()).toBeHidden();
    }
    // the API answers a member too
    const denied = await api(page, `/api/workspaces/${team.ws}`, {});
    expect([403, 404, 405]).toContain(denied.status());
  });

  test("AC-65 · at 360 px the list and the section show one at a time", async ({ browser }) => {
    const team = makeTeam("Narrow");
    const page = await signedIn(browser, team.admin, 360);
    await page.goto(settings(team));
    await expect(sectionNav(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    await expect(page).toHaveURL(settings(team)); // no redirect to Profile on a narrow screen

    await sectionNav(page).getByRole("link", { name: "Account" }).click();
    await expect(page).toHaveURL(settings(team, "account"));
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
    await expect(sectionNav(page)).toBeHidden();
    await page.getByRole("link", { name: "Settings" }).last().click();
    await expect(sectionNav(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeHidden();
  });

  test("AC-65 · at 1280 px /settings opens Profile with the list beside it", async ({
    browser,
  }) => {
    const team = makeTeam("Wide");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team));
    await expect(page).toHaveURL(settings(team, "profile"));
    await expect(sectionNav(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
  });
});

test.describe("settings: profile @smoke", () => {
  test("AC-66 · name, title and time zone save on their own, persist, and show on messages", async ({
    browser,
  }) => {
    const team = makeTeam("Prof");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "profile"));

    const name = page.locator("main").getByLabel("Display name", { exact: true });
    await name.fill("Ananya Rao");
    await name.press("Enter");
    await expect(saved(page)).toBeVisible();
    expect(profileValue(team.member, "display_name")).toBe("Ananya Rao");

    await page.locator("main").getByLabel("Title", { exact: true }).fill("Staff engineer");
    await page.locator("main").getByLabel("Title", { exact: true }).blur();
    await expect.poll(() => profileValue(team.member, "title")).toBe("Staff engineer");

    await page.locator("main").getByLabel("Time zone", { exact: true }).fill("Asia/Kolkata");
    await page.locator("main").getByLabel("Time zone", { exact: true }).blur();
    await expect.poll(() => profileValue(team.member, "time_zone")).toBe("Asia/Kolkata");

    await page.reload();
    await expect(page.locator("main").getByLabel("Display name", { exact: true })).toHaveValue(
      "Ananya Rao",
    );
    await expect(page.locator("main").getByLabel("Title", { exact: true })).toHaveValue(
      "Staff engineer",
    );
    await expect(page.locator("main").getByLabel("Time zone", { exact: true })).toHaveValue(
      "Asia/Kolkata",
    );

    await postMessage(page, team.channelId, "hello from the new name");
    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await expect(row(page, "hello from the new name")).toContainText("Ananya Rao");
  });

  test("AC-72 · a failed save shows an inline error and the previous value comes back", async ({
    browser,
  }) => {
    const team = makeTeam("Fail");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "profile"));
    const before = await page
      .locator("main")
      .getByLabel("Display name", { exact: true })
      .inputValue();

    await page.route("**/api/me/profile", (route) =>
      route.fulfill({ status: 500, json: { error: { code: "internal_error" } } }),
    );
    await page.locator("main").getByLabel("Display name", { exact: true }).fill("Will Not Stick");
    await page.locator("main").getByLabel("Display name", { exact: true }).blur();
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't save" })).toBeVisible();
    await expect(page.locator("main").getByLabel("Display name", { exact: true })).toHaveValue(
      before,
    );
    expect(profileValue(team.member, "display_name")).toBe(before);

    await page.unroute("**/api/me/profile");
    await page.locator("main").getByLabel("Display name", { exact: true }).fill("Sticks Now");
    await page.locator("main").getByLabel("Display name", { exact: true }).blur();
    await expect(saved(page)).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't save" })).toHaveCount(0);
  });

  test("AC-66 · a name over 80 characters can't be typed, and an empty one goes back", async ({
    browser,
  }) => {
    const team = makeTeam("Long");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "profile"));
    const before = await page
      .locator("main")
      .getByLabel("Display name", { exact: true })
      .inputValue();
    await page.locator("main").getByLabel("Display name", { exact: true }).fill("x".repeat(100));
    await expect(page.locator("main").getByLabel("Display name", { exact: true })).toHaveValue(
      "x".repeat(80),
    );
    await page.locator("main").getByLabel("Display name", { exact: true }).fill("   ");
    await page.locator("main").getByLabel("Display name", { exact: true }).blur();
    await expect(page.locator("main").getByLabel("Display name", { exact: true })).toHaveValue(
      before,
    );
  });

  test("AC-66 · an avatar is cropped, uploaded, shown everywhere and removable; SVG is refused", async ({
    browser,
  }) => {
    const team = makeTeam("Avatar");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "profile"));

    await page.getByLabel("Choose a picture").setInputFiles({
      name: "evil.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    await expect(page.getByText("Use a PNG, JPEG or WebP picture up to 5 MB.")).toBeVisible();

    await page.getByLabel("Choose a picture").setInputFiles({
      name: "me.png",
      mimeType: "image/png",
      buffer: PNG,
    });
    const crop = page.getByRole("dialog", { name: "Crop your picture" });
    await expect(crop).toBeVisible();
    await crop.getByLabel("Zoom").fill("2");
    await crop.getByRole("button", { name: "Use this picture" }).click();
    await expect(crop).toBeHidden();
    await expect(page.locator("main [data-avatar-picture]").first()).toBeVisible();
    expect(profileValue(team.member, "avatar_path")).toMatch(/\.webp$|\.png$/);

    // The picture is served to people who can see the profile, and everywhere the avatar shows.
    const asOwner = await page.request.get(`/api/avatars/${team.member.id}`);
    expect(asOwner.status()).toBe(200);
    expect(asOwner.headers()["content-type"]).toMatch(/image\//);
    await postMessage(page, team.channelId, "a message with a picture");
    await page.goto(`/w/${team.ws}/c/${team.channelId}`);
    await expect(
      row(page, "a message with a picture").locator("[data-avatar-picture]"),
    ).toBeVisible();

    await page.goto(settings(team, "profile"));
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator("main [data-avatar-picture]")).toHaveCount(0);
    expect(profileValue(team.member, "avatar_path")).toBe("");
  });
});

test.describe("settings: notifications @smoke", () => {
  test("AC-67 · kinds save per person, muted conversations unmute, and the schedule saves", async ({
    browser,
  }) => {
    const team = makeTeam("Notif");
    sql(`select public.set_channel_mute('${team.member.id}', '${team.channelId}', true);`);
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "notifications"));

    await expect(
      page.locator("main").getByRole("switch", { name: "Direct messages", exact: true }),
    ).toBeChecked();
    await page.locator("main").getByRole("switch", { name: "Mentions", exact: true }).uncheck();
    await expect(saved(page)).toBeVisible();
    await expect.poll(() => profileValue(team.member, "notify_mentions")).toBe("false");
    await page
      .locator("main")
      .getByRole("switch", { name: "Thread replies", exact: true })
      .uncheck();
    await expect.poll(() => profileValue(team.member, "notify_replies")).toBe("false");
    await page.reload();
    await expect(
      page.locator("main").getByRole("switch", { name: "Mentions", exact: true }),
    ).not.toBeChecked();
    await expect(
      page.locator("main").getByRole("switch", { name: "Thread replies", exact: true }),
    ).not.toBeChecked();
    await expect(
      page.locator("main").getByRole("switch", { name: "Direct messages", exact: true }),
    ).toBeChecked();

    const muted = page.getByRole("region", { name: "Muted conversations" });
    await expect(muted).toContainText(`#${team.channelName}`);
    await muted.getByRole("button", { name: `Unmute #${team.channelName}` }).click();
    await expect(muted).toContainText("No muted conversations.");
    expect(
      sqlValue(`select count(*) from public.channel_mute where user_id = '${team.member.id}'`),
    ).toBe("0");
  });

  test("AC-67 · a do-not-disturb schedule that covers now puts the moon on the avatar; times in the person's zone", async ({
    browser,
  }) => {
    const team = makeTeam("Dnd");
    sql(`update public.profile set time_zone = 'Asia/Kolkata' where id = '${team.member.id}'`);
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "notifications"));
    await expect(page.getByText("Uses your time zone, Asia/Kolkata.")).toBeVisible();

    await page
      .locator("main")
      .getByRole("switch", { name: "Turn on do not disturb on a schedule" })
      .check();
    await expect
      .poll(() =>
        sqlValue(
          `select enabled::text from public.dnd_schedule where user_id = '${team.member.id}'`,
        ),
      )
      .toBe("true");
    for (const day of ["Sat", "Sun"]) await page.getByRole("button", { name: day }).click();
    await page.locator("main").getByLabel("From", { exact: true }).fill("00:00");
    await page.locator("main").getByLabel("To", { exact: true }).fill("23:59");
    await expect
      .poll(() =>
        sqlValue(
          `select days::text || ' ' || start_minute || '-' || end_minute from public.dnd_schedule where user_id = '${team.member.id}'`,
        ),
      )
      .toMatch(/^\{.*\} 0-1439$/);
    await expect(page.locator("header [data-dnd], [data-dnd]").first()).toBeVisible({
      timeout: 15_000,
    });
  });

  test("AC-72 · a failed schedule change puts the previous schedule back", async ({ browser }) => {
    const team = makeTeam("DndFail");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "notifications"));
    await page.route("**/api/me/dnd-schedule", (route) =>
      route.fulfill({ status: 500, json: { error: { code: "internal_error" } } }),
    );
    const toggle = page
      .locator("main")
      .getByRole("switch", { name: "Turn on do not disturb on a schedule" });
    // click(), not check(): the mocked save fails at once and the switch can flip back before
    // check() verifies it (as the theme test below).
    await toggle.click();
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't save" })).toBeVisible();
    await expect(toggle).not.toBeChecked();
  });
});

test.describe("settings: appearance @smoke", () => {
  test("AC-68 · the theme applies at once, is in the first HTML after a reload, and spacing follows", async ({
    browser,
  }) => {
    const team = makeTeam("Theme");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "appearance"));
    await expect(page.getByRole("radio", { name: "Match system" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "Comfortable" })).toBeChecked();

    await page.getByRole("radio", { name: "Dark" }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark"); // at once, no reload
    await expect(saved(page)).toBeVisible();
    await page.getByRole("radio", { name: "Compact" }).check();
    await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
    await expect.poll(() => profileValue(team.member, "theme")).toBe("dark");
    await expect.poll(() => profileValue(team.member, "density")).toBe("compact");

    // The server writes data-theme into the first HTML: nothing for the script to flash.
    const html = await (await page.request.get(settings(team, "appearance"))).text();
    expect(html).toMatch(/<html[^>]*data-theme="dark"/);
    expect(html).toMatch(/<html[^>]*data-density="compact"/);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("radio", { name: "Light" }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("AC-68 · Match system follows the browser's setting before first paint", async ({
    browser,
  }) => {
    const team = makeTeam("System");
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __firstTheme?: string }).__firstTheme =
          document.documentElement.dataset.theme;
      });
    });
    await signInAs(page, team.member.email);
    await page.goto(settings(team, "appearance"));
    expect(
      await page.evaluate(() => (window as unknown as { __firstTheme?: string }).__firstTheme),
    ).toBe("dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("AC-68 · a second browser signs in with the same theme, and picks up a later change", async ({
    browser,
  }) => {
    const team = makeTeam("Devices");
    const first = await signedIn(browser, team.member);
    await first.goto(settings(team, "appearance"));
    await first.getByRole("radio", { name: "Dark" }).check();
    await expect.poll(() => profileValue(team.member, "theme")).toBe("dark");

    const second = await signedIn(browser, team.member); // a different device: its own cookies
    const html = await (await second.request.get(settings(team, "appearance"))).text();
    expect(html).toMatch(/<html[^>]*data-theme="dark"/);
    await second.goto(settings(team, "appearance"));
    await expect(second.locator("html")).toHaveAttribute("data-theme", "dark");

    await second.getByRole("radio", { name: "Light" }).check();
    await expect.poll(() => profileValue(team.member, "theme")).toBe("light");
    await first.reload();
    await expect(first.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("AC-72 · a failed theme save puts the previous theme back", async ({ browser }) => {
    const team = makeTeam("ThemeFail");
    const page = await signedIn(browser, team.member);
    await page.goto(settings(team, "appearance"));
    await page.route("**/api/me/preferences", (route) =>
      route.fulfill({ status: 500, json: { error: { code: "internal_error" } } }),
    );
    // click(), not check(): the mocked save fails at once, so the radio can already be back on
    // "Match system" when check() verifies it changed ("Clicking the checkbox did not change its
    // state"). The revert is what this test asserts below.
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't save" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Match system" })).toBeChecked();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  });
});

test.describe("settings: account @smoke", () => {
  test("AC-69 · the email is read-only; a wrong current password is refused; the right one changes it and signs out other sessions", async ({
    browser,
  }) => {
    const team = makeTeam("Acct");
    const page = await signedIn(browser, team.member);
    const other = await signedIn(browser, team.member);
    await page.goto(settings(team, "account"));
    await expect(page.locator("[data-account-email]")).toHaveText(team.member.email);
    await expect(page.getByRole("textbox", { name: "Email" })).toHaveCount(0);

    const current = page.getByLabel("Current password");
    await current.fill("not-the-password");
    await page.getByLabel("New password", { exact: true }).fill("a-brand-new-password-1");
    await page.getByLabel("Confirm new password").fill("something-else-entirely");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("The two passwords don't match.")).toBeVisible();
    await page.getByLabel("Confirm new password").fill("a-brand-new-password-1");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Current password is incorrect.")).toBeVisible();

    await current.fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(
      page.getByText("Password changed. Your other sessions were signed out."),
    ).toBeVisible();

    // this browser stays signed in, the other one is signed out
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
    await other.goto(settings(team, "profile"));
    await expect(other).toHaveURL(/\/sign-in/);

    // the new password works
    const fresh = await browser.newPage();
    await fresh.goto("/sign-in");
    await fresh.getByLabel("Email").fill(team.member.email);
    await fresh.getByLabel("Password").fill("a-brand-new-password-1");
    await fresh.getByRole("button", { name: "Sign in" }).click();
    await expect(fresh).toHaveURL(/\/w\/[0-9a-f-]{36}/);
  });

  test("AC-69 · sign out of all other sessions signs the other browser out and keeps this one", async ({
    browser,
  }) => {
    const team = makeTeam("Sess");
    const page = await signedIn(browser, team.member);
    const other = await signedIn(browser, team.member);
    await page.goto(settings(team, "account"));
    await page.getByRole("button", { name: "Sign out of all other sessions" }).click();
    await expect(page.getByText("Other sessions were signed out.")).toBeVisible();
    await other.goto(settings(team, "profile"));
    await expect(other).toHaveURL(/\/sign-in/);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  });
});

test.describe("settings: workspace and members @smoke", () => {
  test("AC-70 · renaming the workspace shows the new name to everyone without a reload", async ({
    browser,
  }) => {
    const team = makeTeam("Rename");
    const admin = await signedIn(browser, team.admin);
    const member = await signedIn(browser, team.member);
    await member.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(member);
    await expect(member.locator("[data-workspace-name]")).toHaveText(team.name);

    await admin.goto(settings(team, "workspace"));
    const field = admin.locator("main").getByLabel("Workspace name", { exact: true });
    await field.fill("Northwind Traders");
    await field.press("Enter");
    await expect(saved(admin)).toBeVisible();
    await expect(member.locator("[data-workspace-name]")).toHaveText("Northwind Traders");
    await expect(admin.locator("[data-workspace-name]")).toHaveText("Northwind Traders");
    expect(sqlValue(`select name from public.workspace where id = '${team.ws}'`)).toBe(
      "Northwind Traders",
    );

    await field.fill("x".repeat(100));
    await expect(field).toHaveValue("x".repeat(80));
    await field.fill("");
    await field.blur();
    await expect(field).toHaveValue("Northwind Traders");
  });

  test("AC-71 · the list is searchable, roles change, and the last admin is refused", async ({
    browser,
  }) => {
    const team = makeTeam("Roles");
    const admin = await signedIn(browser, team.admin);
    await admin.goto(settings(team, "members"));

    const rows = admin.locator("[data-member]");
    await expect(rows).toHaveCount(2);
    await expect(admin.locator(`[data-member="${team.member.id}"]`)).toContainText(
      team.member.email,
    );
    await expect(admin.locator(`[data-member="${team.member.id}"]`)).toContainText("Never");
    await admin.getByLabel("Search members").fill(team.member.email.toUpperCase());
    await expect(rows).toHaveCount(1);
    await admin.getByLabel("Search members").fill("nobody-matches-this");
    await expect(admin.getByText("No one matches.")).toBeVisible();
    await admin.getByLabel("Search members").fill("");
    await expect(rows).toHaveCount(2);

    const memberRow = admin.locator(`[data-member="${team.member.id}"]`);
    await memberRow.getByLabel("Role").selectOption("admin");
    await expect
      .poll(() =>
        sqlValue(
          `select role from public.workspace_member where user_id = '${team.member.id}' and workspace_id = '${team.ws}'`,
        ),
      )
      .toBe("admin");

    // two admins: the first can step down; the last one can't
    const ownRow = admin.locator(`[data-member="${team.admin.id}"]`);
    await memberRow.getByLabel("Role").selectOption("member");
    await expect
      .poll(() =>
        sqlValue(
          `select role from public.workspace_member where user_id = '${team.member.id}' and workspace_id = '${team.ws}'`,
        ),
      )
      .toBe("member");
    await ownRow.getByLabel("Role").selectOption("member");
    await expect(admin.getByText("A workspace needs at least one admin.")).toBeVisible();
    await expect(ownRow.getByLabel("Role")).toHaveValue("admin");
    expect(
      sqlValue(
        `select role from public.workspace_member where user_id = '${team.admin.id}' and workspace_id = '${team.ws}'`,
      ),
    ).toBe("admin");
    await expect(ownRow.getByRole("button", { name: "Deactivate" })).toBeDisabled();
  });

  test("AC-71 · a deactivated member is signed out within a minute, keeps their messages labelled, and is restored by reactivation", async ({
    browser,
  }) => {
    const team = makeTeam("Deact");
    const admin = await signedIn(browser, team.admin);
    const member = await signedIn(browser, team.member);
    await member.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(member);
    await postMessage(member, team.channelId, "a message from someone about to leave");

    await admin.goto(settings(team, "members"));
    const memberRow = admin.locator(`[data-member="${team.member.id}"]`);
    await memberRow.getByRole("button", { name: "Deactivate" }).click();
    const confirm = admin.getByRole("dialog", { name: /^Deactivate / });
    await expect(confirm).toContainText("They will be signed out of this workspace");
    await confirm.getByRole("button", { name: "Deactivate" }).click();
    await expect(admin.locator(`[data-member="${team.member.id}"]`)).toContainText("Deactivated");

    // the member's open tab loses the workspace: at once through the event, at the latest by heartbeat
    await expect(
      member.getByRole("heading", { name: "Your access to this workspace was turned off" }),
    ).toBeVisible({ timeout: 60_000 });
    await member.goto(`/w/${team.ws}/c/${team.channelId}`);
    await expect(
      member.getByRole("heading", { name: "Your access to this workspace was turned off" }),
    ).toBeVisible();
    expect(
      (
        await api(member, `/api/channels/${team.channelId}/messages`, {
          body: "x",
          clientMsgId: crypto.randomUUID(),
        })
      ).status(),
    ).toBeGreaterThanOrEqual(403);

    // the message stays, attributed and labelled
    await admin.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(admin);
    const message = row(admin, "a message from someone about to leave");
    await expect(message).toContainText(team.member.name);
    await expect(message).toContainText("(deactivated)");

    // reactivation brings the workspace back
    await admin.goto(settings(team, "members"));
    await admin
      .locator(`[data-member="${team.member.id}"]`)
      .getByRole("button", { name: "Reactivate" })
      .click();
    await expect(admin.locator(`[data-member="${team.member.id}"]`)).toContainText("Active");
    await member.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(member);
    await expect(row(member, "a message from someone about to leave")).toBeVisible();
    await expect(row(member, "a message from someone about to leave")).not.toContainText(
      "(deactivated)",
    );
  });

  test("AC-71 · an admin can't deactivate themselves, and the person is gone from mentions and DM candidates", async ({
    browser,
  }) => {
    const team = makeTeam("Gone");
    const admin = await signedIn(browser, team.admin);
    await admin.goto(settings(team, "members"));
    await expect(
      admin.locator(`[data-member="${team.admin.id}"]`).getByRole("button", { name: "Deactivate" }),
    ).toBeDisabled();

    await admin.goto(`/w/${team.ws}/c/${team.channelId}`);
    await live(admin);
    await admin.getByLabel(`Message #${team.channelName}`).fill(`@${team.member.name.slice(0, 6)}`);
    await expect(admin.getByRole("listbox")).toContainText(team.member.name);

    sql(
      `select public.set_member_status('${team.admin.id}', '${team.ws}', '${team.member.id}', false, 'e2e');`,
    );
    await admin.reload();
    await live(admin);
    await admin.getByLabel(`Message #${team.channelName}`).fill(""); // the draft was kept: change it
    await admin.getByLabel(`Message #${team.channelName}`).fill(`@${team.member.name.slice(0, 6)}`);
    await expect(admin.getByText("No one by that name in this channel")).toBeVisible();
  });
});

test.describe("settings accessibility @smoke", () => {
  for (const width of [360, 1280]) {
    test(`AC-65 to AC-72 · every settings section passes axe at ${width} px`, async ({
      browser,
    }) => {
      const team = makeTeam(`Axe${width}`);
      const page = await signedIn(browser, team.admin, width);
      for (const section of [
        "profile",
        "notifications",
        "appearance",
        "account",
        "workspace",
        "members",
      ]) {
        await page.goto(settings(team, section));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        if (section === "members") await expect(page.locator("[data-members]")).toBeVisible();
        await expectNoSeriousA11yViolations(page);
      }
      await page.goto(settings(team));
      await expect(sectionNav(page)).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      const dark = await page.context().newPage();
      await dark.emulateMedia({ colorScheme: "dark" });
      await dark.goto(settings(team, "appearance"));
      await expect(dark.getByRole("heading", { level: 1, name: "Appearance" })).toBeVisible();
      await expectNoSeriousA11yViolations(dark);
    });
  }

  test("AC-71 · the deactivated notice passes axe at 360 and 1280 px", async ({ browser }) => {
    for (const width of [360, 1280]) {
      const team = makeTeam(`AxeNotice${width}`);
      const page = await signedIn(browser, team.member, width);
      sql(
        `select public.set_member_status('${team.admin.id}', '${team.ws}', '${team.member.id}', false, 'e2e');`,
      );
      await page.goto(`/w/${team.ws}`);
      await expect(
        page.getByRole("heading", { name: "Your access to this workspace was turned off" }),
      ).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    }
  });
});
