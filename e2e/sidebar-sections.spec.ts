import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn } from "./support/auth";
import { createUser, sql, unique, type TestUser } from "./support/users";

// Slice 17 · sidebar sections (docs/plans/slice-17.md §3.4; AC-83 to AC-85). Each test makes its
// own workspace and people, so the seed users' sidebars are never arranged by a test.

interface Team {
  ws: string;
  member: TestUser;
  first: string;
  second: string;
}

function makeTeam(prefix: string): Team {
  const ws = crypto.randomUUID();
  const admin = createUser(`${prefix}Admin`);
  const member = createUser(`${prefix}Member`);
  const first = unique("sb-a-");
  const second = unique("sb-b-");
  sql(`
    insert into public.workspace (id, name, created_by) values ('${ws}', 'Team ${prefix}', '${admin.id}');
    insert into public.workspace_member (workspace_id, user_id, role)
      values ('${ws}', '${admin.id}', 'admin'), ('${ws}', '${member.id}', 'member');
    update public.profile set last_workspace_id = '${ws}' where id in ('${admin.id}', '${member.id}');
    with made as (
      insert into public.channel (workspace_id, name, visibility, created_by)
      values ('${ws}', '${first}', 'public', '${admin.id}'), ('${ws}', '${second}', 'public', '${admin.id}')
      returning id
    )
    insert into public.channel_member (channel_id, user_id, workspace_id)
      select id, u, '${ws}' from made cross join (values ('${admin.id}'::uuid), ('${member.id}'::uuid)) as p(u);`);
  return { ws, member, first, second };
}

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Channels" }).first();
const section = (page: Page, kind: string) =>
  sidebar(page).locator(`[data-sidebar-section="${kind}"]`);
const heading = (page: Page, title: string) =>
  sidebar(page).getByRole("button", { name: title, exact: true });

test.describe("Sidebar sections", () => {
  test("AC-83 c7 · collapsing Channels keeps the open channel, persists across a reload and reaches a second tab @smoke", async ({
    page,
    context,
  }) => {
    const team = makeTeam("Sbc");
    await signIn(page, team.member.email);
    // Land on the first channel, so it is the open one.
    await sidebar(page).getByRole("link", { name: team.first }).click();
    await expect(page.getByRole("heading", { level: 1, name: `#${team.first}` })).toBeVisible();
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(other.locator("[data-user-events='joined']")).toBeAttached();
    await expect(sidebar(other).getByRole("link", { name: team.second })).toBeVisible();

    await heading(page, "Channels").click();
    await expect(heading(page, "Channels")).toHaveAttribute("aria-expanded", "false");
    await expect(section(page, "channels")).toHaveAttribute("data-collapsed", "true");
    // The open channel stays; the other one is folded away.
    await expect(sidebar(page).getByRole("link", { name: team.first })).toBeVisible();
    await expect(sidebar(page).getByRole("link", { name: team.second })).toHaveCount(0);

    // The second tab follows (sidebar.changed), and a reload keeps it (stored per person).
    await expect(sidebar(other).getByRole("link", { name: team.second })).toHaveCount(0);
    await page.reload();
    await expect(heading(page, "Channels")).toHaveAttribute("aria-expanded", "false");
    await expect(sidebar(page).getByRole("link", { name: team.second })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);

    await heading(page, "Channels").click();
    await expect(sidebar(page).getByRole("link", { name: team.second })).toBeVisible();
    await expect(sidebar(other).getByRole("link", { name: team.second })).toBeVisible();
  });

  test("AC-84 c9 · the header star moves a channel to Starred; Unstar from its sidebar menu moves it back @smoke", async ({
    page,
  }) => {
    const team = makeTeam("Sbs");
    await signIn(page, team.member.email);
    await sidebar(page).getByRole("link", { name: team.second }).click();
    await expect(page.getByRole("heading", { level: 1, name: `#${team.second}` })).toBeVisible();
    await expect(section(page, "starred")).toHaveCount(0);

    const star = page.getByRole("button", { name: "Star", exact: true });
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await star.click();
    await expect(page.getByRole("button", { name: "Unstar", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(section(page, "starred").getByRole("link", { name: team.second })).toBeVisible();
    await expect(section(page, "channels").getByRole("link", { name: team.second })).toHaveCount(0);

    // A reload reads it back from the server.
    await page.reload();
    await expect(section(page, "starred").getByRole("link", { name: team.second })).toBeVisible();

    await sidebar(page)
      .getByRole("button", { name: `More options for ${team.second}` })
      .click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole("menuitem", { name: "Unstar" }).click();
    await expect(section(page, "starred")).toHaveCount(0);
    await expect(section(page, "channels").getByRole("link", { name: team.second })).toBeVisible();
    await expect(page.getByRole("button", { name: "Star", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("AC-85 c16 · a personal section: create, Move to…, rename, delete @smoke", async ({
    page,
  }) => {
    const team = makeTeam("Sbp");
    await signIn(page, team.member.email);

    await sidebar(page).getByRole("button", { name: "New section" }).click();
    const dialog = page.getByRole("dialog", { name: "New section" });
    await dialog.getByLabel("Section name").fill("Launch");
    await expectNoSeriousA11yViolations(page);
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(heading(page, "Launch")).toBeVisible();

    // The same name in another case is refused inline.
    await sidebar(page).getByRole("button", { name: "New section" }).click();
    await page
      .getByRole("dialog", { name: "New section" })
      .getByLabel("Section name")
      .fill("LAUNCH");
    await page
      .getByRole("dialog", { name: "New section" })
      .getByRole("button", { name: "Create" })
      .click();
    await expect(page.getByRole("dialog", { name: "New section" }).getByRole("alert")).toHaveText(
      "You already have a section with that name.",
    );
    await page
      .getByRole("dialog", { name: "New section" })
      .getByRole("button", { name: "Cancel" })
      .click();

    // Move to… › Launch
    await sidebar(page)
      .getByRole("button", { name: `More options for ${team.second}` })
      .click();
    await page
      .getByRole("group", { name: "Move to…" })
      .getByRole("menuitem", { name: "Launch" })
      .click();
    // A section is a region named by its heading. (A `has:` locator must be relative to the
    // section; `heading(page, …)` starts at the page's navigation, so it never matched.)
    const launch = sidebar(page).getByRole("region", { name: "Launch", exact: true });
    await expect(launch.getByRole("link", { name: team.second })).toBeVisible();
    await expect(section(page, "channels").getByRole("link", { name: team.second })).toHaveCount(0);

    // Rename
    await sidebar(page).getByRole("button", { name: "Options for section Launch" }).click();
    await page.getByRole("menuitem", { name: "Rename section" }).click();
    const rename = page.getByRole("dialog", { name: "Rename section" });
    await rename.getByLabel("Section name").fill("Q1 launch");
    await rename.getByRole("button", { name: "Save" }).click();
    await expect(heading(page, "Q1 launch")).toBeVisible();

    // Delete: the channel goes back to Channels.
    await sidebar(page).getByRole("button", { name: "Options for section Q1 launch" }).click();
    await page.getByRole("menuitem", { name: "Delete section" }).click();
    await page
      .getByRole("dialog", { name: "Delete Q1 launch?" })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(heading(page, "Q1 launch")).toHaveCount(0);
    await expect(section(page, "channels").getByRole("link", { name: team.second })).toBeVisible();
  });
});
