import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { signIn } from "./support/auth";

// Slice 3 · create, browse, preview and header (docs/plans/slice-3.md §3 PR 4).
// Every channel a test creates carries a random suffix, so reruns and parallel workers never
// collide on names (plan §5 risk), and no test depends on the number of channels.

const WORKSPACE = "b0000000-0000-4000-8000-000000000001";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const NOT_FOUND = "This channel doesn't exist or you can't see it.";
const channelPath = (id: string) => `/w/${WORKSPACE}/c/${id}`;
const browsePath = `/w/${WORKSPACE}/browse`;
const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/** A signed-in API call from the page's context (cookies), with the Origin the API requires. */
async function api(page: Page, path: string, data: unknown) {
  const origin = new URL(page.url()).origin;
  return page.request.post(path, { data, headers: { origin } });
}

/** Creates a public channel through the API as the page's user; returns its id. */
async function createPublic(page: Page, name: string, topic?: string) {
  const response = await api(page, `/api/workspaces/${WORKSPACE}/channels`, {
    name,
    visibility: "public",
    ...(topic ? { topic } : {}),
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * No API deletes a channel (api.md §3.3), so the test sets `deleted_at` directly in the local
 * stack's database, as the plan says (§2 Out). Local development credentials only.
 */
function markDeleted(channelId: string) {
  const url =
    process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  execFileSync("psql", [
    url,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `update public.channel set deleted_at = now() where id = '${channelId}'`,
  ]);
}

/** Opens SCR-07 from the sidebar "Add channels" row (behind the "Channels" disclosure on narrow screens). */
async function openCreate(page: Page) {
  const narrow = page.getByText("Channels", { exact: true }).and(page.locator("summary"));
  if (await narrow.isVisible()) await narrow.click();
  await page.getByRole("button", { name: "Add channels" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a channel" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("channels: create, browse, preview @smoke", () => {
  test('AC-05 · Priya creates a private channel from "+"; it opens and appears in her sidebar with a lock', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    const name = unique("plans");

    const dialog = await openCreate(page);
    await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
    await expect(dialog.getByRole("radio", { name: /Public/ })).toBeChecked();
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByRole("radio", { name: /Private/ }).check();
    await dialog.getByRole("button", { name: "Create" }).click();

    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: `#${name}` })).toBeVisible();
    await expect(page.getByRole("img", { name: "Private channel" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: `Message #${name}` })).toBeEnabled();
    const sidebar = page.getByRole("navigation", { name: "Channels" });
    await expect(sidebar.getByRole("link", { name: `${name} (private)` })).toBeVisible();
  });

  test('AC-35 · creating "general" shows "A channel with this name exists"; "My Channel!" shows the name rule', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    const dialog = await openCreate(page);

    await dialog.getByLabel("Name").fill("General");
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog.getByText("A channel with this name exists")).toBeVisible();
    await expect(dialog.getByLabel("Name")).toHaveValue("General");

    await dialog.getByLabel("Name").fill("My Channel!");
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(
      dialog.getByText("Use lowercase letters, numbers, hyphens and underscores (up to 80)"),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/${GENERAL}$`));
  });

  test("AC-06 · Priya browses, previews a public channel she isn't in, joins it, and posts", async ({
    browser,
  }) => {
    const vikram = await (await browser.newContext()).newPage();
    await signIn(vikram, "vikram@acme.test");
    const name = unique("design");
    const topic = `Design reviews ${name}`;
    const id = await createPublic(vikram, name, topic);
    const hello = `First post in ${name}`;
    const posted = await api(vikram, `/api/channels/${id}/messages`, {
      body: hello,
      clientMsgId: crypto.randomUUID(),
    });
    expect(posted.status()).toBe(201);

    const priya = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage();
    await signIn(priya, "priya@acme.test");
    await priya.getByRole("link", { name: "Browse channels" }).click();
    await expect(priya).toHaveURL(new RegExp(`${browsePath}$`));
    await expect(priya.getByRole("heading", { name: "Browse channels" })).toBeVisible();

    await priya.getByLabel("Filter channels").fill(name);
    const row = priya.getByRole("listitem").filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row.getByText(topic)).toBeVisible();
    await expect(row.getByText("1 member")).toBeVisible();
    await expect(row.getByRole("button", { name: `Join #${name}` })).toBeVisible();

    await priya.getByLabel("Filter channels").fill(`${name}-nothing`);
    await expect(priya.getByText(`No channels match '${name}-nothing'`)).toBeVisible();
    await priya.getByLabel("Filter channels").fill(name);

    // Public preview (SCR-04 "Public, not joined"): messages visible, Join in the composer slot.
    await row.getByRole("link", { name: `#${name}` }).click();
    await expect(priya).toHaveURL(new RegExp(`/c/${id}$`));
    await expect(priya.getByText(hello)).toBeVisible();
    await expect(priya.getByRole("textbox", { name: `Message #${name}` })).toHaveCount(0);
    await priya.getByRole("button", { name: "Join channel" }).click();

    const composer = priya.getByRole("textbox", { name: `Message #${name}` });
    await expect(composer).toBeEnabled();
    const text = `Joined via browse ${Date.now()}`;
    await composer.fill(text);
    await composer.press("Enter");
    await expect(priya.locator("li", { hasText: text })).toBeVisible();
    await expect(priya.locator("li", { hasText: text }).getByText("Not sent")).toHaveCount(0);

    await priya.goto(browsePath);
    await priya.getByLabel("Filter channels").fill(name);
    await expect(
      priya.getByRole("listitem").filter({ hasText: name }).getByText("Joined"),
    ).toBeVisible();
  });

  test('AC-06 · Meera (guest) has no "Add channels" or "Browse channels", and /browse shows not found', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "meera@acme.test");
    await expect(page.getByRole("heading", { name: "#project-x" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add channels" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Browse channels" })).toHaveCount(0);

    await page.goto(browsePath);
    await expect(page.getByText(NOT_FOUND)).toBeVisible();
    await expect(page.getByText("general")).toHaveCount(0);
  });

  test("AC-07 · Browse never lists #finance for Priya", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    await page.goto(browsePath);
    const list = page.getByRole("list", { name: "Public channels" });
    await expect(list.getByRole("link", { name: "#general" })).toBeVisible();
    await expect(list.getByText("finance")).toHaveCount(0);
    expect(await page.content()).not.toContain("finance");
  });

  test("AC-11 · the #general header shows name, public icon, topic and member count", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, "priya@acme.test");
    await page.goto(channelPath(GENERAL));
    const header = page.locator("main header");
    await expect(header.getByRole("heading", { name: "#general" })).toBeVisible();
    await expect(header.getByRole("img", { name: "Public channel" })).toBeVisible();
    await expect(header.getByText("Company-wide announcements and chat")).toBeVisible();
    await expect(header.getByText(/^\d+ members?$/)).toBeVisible();
  });

  test("AC-37 · a deleted channel, a wrong id, and #general for Meera show the same text", async ({
    browser,
  }) => {
    const priya = await (await browser.newContext()).newPage();
    await signIn(priya, "priya@acme.test");
    const deleted = await createPublic(priya, unique("gone"));
    markDeleted(deleted);

    for (const id of [deleted, crypto.randomUUID(), "not-a-uuid"]) {
      await priya.goto(channelPath(id));
      await expect(priya.getByText(NOT_FOUND)).toBeVisible();
      await expect(priya.getByRole("link", { name: "Go to workspace home" })).toBeVisible();
    }

    const meera = await (await browser.newContext()).newPage();
    await signIn(meera, "meera@acme.test");
    await meera.goto(channelPath(GENERAL));
    await expect(meera.getByText(NOT_FOUND)).toBeVisible();
    await expect(meera.getByRole("link", { name: "Go to workspace home" })).toBeVisible();
  });

  for (const width of [360, 1280]) {
    test(`a11y · SCR-07 default and error, SCR-13 default and empty (${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await signIn(page, "priya@acme.test");

      const dialog = await openCreate(page);
      await expectNoSeriousA11yViolations(page);
      await dialog.getByLabel("Name").fill("general");
      await dialog.getByRole("button", { name: "Create" }).click();
      await expect(dialog.getByText("A channel with this name exists")).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      await page.goto(browsePath);
      await expect(page.getByRole("link", { name: "#general" })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      // Empty: no public channel in the workspace. Browse reads under RLS from the browser, so
      // the read is answered with an empty list.
      await page.route("**/rest/v1/channel?*", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
      );
      await page.goto(browsePath);
      await expect(page.getByText("No public channels yet")).toBeVisible();
      await expect(page.getByRole("button", { name: "Create a channel" }).last()).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }
});
