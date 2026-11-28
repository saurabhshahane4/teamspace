import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  channelPath,
  composer,
  live,
  messages,
  privateChannel,
  requesterPage,
  row,
} from "./support/polish";

// Slice 8 · message formatting (docs/plans/slice-8.md §3.4; AC-47). Built from React elements,
// never HTML: typed markup stays text.

async function send(page: Page, channelName: string, text: string) {
  await composer(page, channelName).fill(text);
  await composer(page, channelName).press("Enter");
}

test.describe("formatting @smoke", () => {
  test("AC-47 · a message renders bold, italic, strike, code and a link that opens in a new tab", async ({
    browser,
  }) => {
    const { page } = await requesterPage(browser, "Fmt");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const tag = `t${Date.now()}`;
    await send(
      page,
      channel.name,
      `${tag} *bold* and _italic_ and ~gone~ and \`const x = 1\` see https://example.com/docs, ok`,
    );

    const message = row(page, tag);
    await expect(message.locator("strong")).toHaveText("bold");
    await expect(message.locator("em")).toHaveText("italic");
    await expect(message.locator("s")).toHaveText("gone");
    await expect(message.locator("code")).toHaveText("const x = 1");
    const link = message.getByRole("link", { name: "https://example.com/docs" });
    await expect(link).toHaveAttribute("href", "https://example.com/docs");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    // The comma after the address isn't part of the link.
    await expect(message).toContainText("https://example.com/docs, ok");
  });

  test("AC-47 · quotes, lists and fenced code blocks render as blocks", async ({ browser }) => {
    const { page } = await requesterPage(browser, "Fmt");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const tag = `b${Date.now()}`;
    await send(
      page,
      channel.name,
      `${tag}\n> quoted *line*\n- one\n- two\n\n1. first\n2. second\n\`\`\`\nlet a = *1*;\nlet b = 2;\n\`\`\``,
    );
    const message = row(page, tag);
    await expect(message.locator("blockquote")).toHaveText("quoted line");
    await expect(message.locator("blockquote strong")).toHaveText("line");
    await expect(message.locator("ul > li")).toHaveText(["one", "two"]);
    await expect(message.locator("ol > li")).toHaveText(["first", "second"]);
    await expect(message.locator("pre")).toHaveText("let a = *1*;\nlet b = 2;");
    await expect(message.locator("pre strong")).toHaveCount(0);
  });

  test("AC-47 · typed HTML and script stay text; javascript: isn't linked; nothing runs", async ({
    browser,
  }) => {
    const { page } = await requesterPage(browser, "Fmt");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const tag = `h${Date.now()}`;
    await send(
      page,
      channel.name,
      `${tag} <b>raw</b> <img src=x onerror="window.__pwned=1"> <script>window.__pwned=1</script> javascript:window.__pwned=1 [x](javascript:window.__pwned=1)`,
    );
    const message = row(page, tag);
    await expect(message).toContainText("<b>raw</b>");
    await expect(message).toContainText('<img src=x onerror="window.__pwned=1">');
    await expect(message).toContainText("<script>window.__pwned=1</script>");
    await expect(message.locator("b, img, script, iframe")).toHaveCount(0);
    await expect(message.locator("a")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>).__pwned),
    ).toBeUndefined();
    // The same after a reload (the server-rendered page).
    await page.reload();
    await expect(row(page, tag)).toContainText("<b>raw</b>");
    await expect(row(page, tag).locator("b, img, script")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>).__pwned),
    ).toBeUndefined();
  });

  test("AC-47 · an unterminated marker stays as typed", async ({ browser }) => {
    const { page } = await requesterPage(browser, "Fmt");
    const channel = await privateChannel(page);
    await page.goto(channelPath(channel.id));
    await live(page);
    const tag = `u${Date.now()}`;
    await send(page, channel.name, `${tag} *not closed and snake_case_name`);
    await expect(row(page, tag)).toContainText(`${tag} *not closed and snake_case_name`);
    await expect(row(page, tag).locator("strong, em")).toHaveCount(0);
  });
});

test.describe("formatting accessibility @smoke", () => {
  for (const width of [360, 1280]) {
    test(`AC-47 · a formatted message passes axe at ${width} px`, async ({ browser }) => {
      const { page } = await requesterPage(browser, "Fmt", width);
      const channel = await privateChannel(page);
      await page.goto(channelPath(channel.id));
      await live(page);
      const tag = `x${Date.now()}`;
      await send(
        page,
        channel.name,
        `${tag} *bold* _it_ \`code\` https://example.com\n> quote\n- a\n- b\n\`\`\`\nblock\n\`\`\``,
      );
      await expect(row(page, tag).locator("pre")).toBeVisible();
      await expect(messages(page)).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }
});
