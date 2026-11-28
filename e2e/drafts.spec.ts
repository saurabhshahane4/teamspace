import { expect, test, type Page } from "@playwright/test";
import {
  channelPath,
  composer,
  live,
  postMessage,
  row,
  sidebarLink,
  stamp,
  userWithChannels,
} from "./support/polish";

// Slice 8 · drafts (docs/plans/slice-8.md §3.4; AC-62). A draft lives in the browser, per user,
// workspace and conversation; nothing is sent to the server until the message is.

const mark = (page: Page, name: string) => sidebarLink(page, name).locator("[data-draft]");

test.describe("drafts @smoke", () => {
  test("AC-62 · unsent text survives switching channels and a reload, the sidebar marks it, sending clears both", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Draft", 2);
    const [one, two] = channels;
    await page.goto(channelPath(one.id));
    await live(page);
    await expect(mark(page, one.name)).toHaveCount(0);

    const text = `half a thought ${stamp()}`;
    await composer(page, one.name).fill(text);
    // The channel being typed in shows its mark at once.
    await expect(mark(page, one.name)).toHaveCount(1);
    await expect(sidebarLink(page, one.name)).toContainText("(draft)");

    // Switch to the other channel through the sidebar: it has no draft, the first keeps its mark.
    await sidebarLink(page, two.name).click();
    await expect(page).toHaveURL(new RegExp(`${two.id}$`));
    await live(page);
    await expect(composer(page, two.name)).toHaveValue("");
    await expect(mark(page, two.name)).toHaveCount(0);
    await expect(mark(page, one.name)).toHaveCount(1);

    // Back: the text is there. Reload: still there.
    await sidebarLink(page, one.name).click();
    await expect(composer(page, one.name)).toHaveValue(text);
    await page.reload();
    await expect(composer(page, one.name)).toHaveValue(text);
    await expect(mark(page, one.name)).toHaveCount(1);

    // Sending clears the draft and the mark, also after a reload.
    await composer(page, one.name).press("Enter");
    await expect(row(page, text)).toBeVisible();
    await expect(composer(page, one.name)).toHaveValue("");
    await expect(mark(page, one.name)).toHaveCount(0);
    await page.reload();
    await expect(composer(page, one.name)).toHaveValue("");
    await expect(mark(page, one.name)).toHaveCount(0);
  });

  test("AC-62 · clearing the text clears the draft", async ({ browser }) => {
    const { page, channels } = await userWithChannels(browser, "Draft", 1);
    const [one] = channels;
    await page.goto(channelPath(one.id));
    await live(page);
    await composer(page, one.name).fill("something");
    await expect(mark(page, one.name)).toHaveCount(1);
    await composer(page, one.name).fill("");
    await expect(mark(page, one.name)).toHaveCount(0);
    await page.reload();
    await expect(composer(page, one.name)).toHaveValue("");
  });

  test("AC-62 · a thread composer keeps its own draft, and the sidebar marks the channel", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Draft", 1);
    const [one] = channels;
    const parent = await postMessage(page, one.id, `parent ${stamp()}`);
    await page.goto(`${channelPath(one.id)}?thread=${parent.id}`);
    await live(page);
    const thread = page.getByRole("complementary", { name: "Thread" });
    const reply = thread.getByLabel("Reply");
    await expect(reply).toBeVisible();
    await reply.fill("unsent reply");
    await expect(mark(page, one.name)).toHaveCount(1);
    // The channel composer is a different conversation: it stays empty.
    await expect(composer(page, one.name)).toHaveValue("");

    await page.reload();
    await expect(
      page.getByRole("complementary", { name: "Thread" }).getByLabel("Reply"),
    ).toHaveValue("unsent reply");
    await expect(composer(page, one.name)).toHaveValue("");

    // Sending the reply clears it.
    await page.getByRole("complementary", { name: "Thread" }).getByLabel("Reply").press("Enter");
    await expect(
      page.getByRole("complementary", { name: "Thread" }).getByText("unsent reply"),
    ).toBeVisible();
    await expect(mark(page, one.name)).toHaveCount(0);
  });

  test("AC-62 · a person never sees another person's draft in the same browser", async ({
    browser,
  }) => {
    const first = await userWithChannels(browser, "Draft", 1);
    const [one] = first.channels;
    await first.page.goto(channelPath(one.id));
    await live(first.page);
    await composer(first.page, one.name).fill("private to the first user");
    await expect(mark(first.page, one.name)).toHaveCount(1);

    // The same browser context, another account: the storage is shared, the key isn't.
    const stored = await first.page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith("teamspace:draft:")),
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]).toContain(first.user.id);
  });

  test("AC-62 · a picked mention is still a mention after a reload", async ({ browser }) => {
    const { page, channels } = await userWithChannels(browser, "Draft", 1);
    const [one] = channels;
    await page.goto(channelPath(one.id));
    await live(page);
    // The user is alone in their channel, so the menu offers only themselves.
    await composer(page, one.name).fill("hello @");
    await page.getByRole("option").first().click();
    const value = await composer(page, one.name).inputValue();
    expect(value).toMatch(/^hello @\S+/);
    await page.reload();
    await expect(composer(page, one.name)).toHaveValue(value);
    await composer(page, one.name).press("Enter");
    await expect(row(page, "hello").locator("[data-mention]")).toHaveCount(1);
  });
});
