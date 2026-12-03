import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  addMember,
  channelPath,
  live,
  messages,
  postMessage,
  PRIYA,
  privateChannel,
  row,
  seedPage,
  sharedChannel,
  stamp,
} from "./support/polish";
import { isNarrow, openActionSheet } from "./support/mobile";

// Slice 8 · emoji reactions (docs/plans/slice-8.md §3.4; AC-46). Each test has its own channel.

const reactions = (page: Page, text: string) =>
  row(page, text).getByRole("group", { name: "Reactions" });
const chip = (page: Page, text: string, label: string) =>
  reactions(page, text).getByRole("button", { name: label });

/** Hover the message, open "Add reaction" and pick `emoji`. */
async function react(page: Page, text: string, emoji: string) {
  // AC-105: below `tablet` reactions are in the message's action sheet.
  if (isNarrow(page)) {
    const sheet = await openActionSheet(row(page, text));
    await sheet
      .getByRole("group", { name: "Quick reactions" })
      .getByRole("button", { name: emoji })
      .click();
    await expect(sheet).toBeHidden();
    return;
  }
  await row(page, text).hover();
  await row(page, text).getByRole("button", { name: "Add reaction" }).click();
  await page
    .getByRole("group", { name: "Choose a reaction" })
    .getByRole("button", { name: emoji })
    .click();
}

test.describe("reactions @smoke", () => {
  test("AC-46 · a reaction shows for a second browser live with its count, highlight and who reacted", async ({
    browser,
  }) => {
    const { vikram, priya, channel, body } = await sharedChannel(browser);
    await vikram.goto(channelPath(channel.id));
    await priya.goto(channelPath(channel.id));
    await live(vikram);
    await live(priya);
    await expect(row(priya, body)).toBeVisible();

    // Priya reacts; Vikram sees the chip, not highlighted, within a second.
    await react(priya, body, "👍");
    await expect(chip(priya, body, "👍 1")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(vikram, body, "👍 1")).toBeVisible({ timeout: 3_000 });
    await expect(chip(vikram, body, "👍 1")).toHaveAttribute("aria-pressed", "false");

    // Vikram adds his own with one click on the chip: the count is 2 on both pages.
    await chip(vikram, body, "👍 1").click();
    await expect(chip(vikram, body, "👍 2")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(priya, body, "👍 2")).toBeVisible({ timeout: 3_000 });

    // Who reacted: on hover and on keyboard focus.
    await chip(vikram, body, "👍 2").hover();
    await expect(vikram.getByRole("tooltip")).toContainText("Priya");
    await expect(vikram.getByRole("tooltip")).toContainText("You");
    // Clicking left the chip focused, which also shows the list: blur, then move the pointer away.
    await chip(vikram, body, "👍 2").evaluate((el) => (el as HTMLElement).blur());
    await vikram.mouse.move(0, 0);
    await expect(vikram.getByRole("tooltip")).toBeHidden();
    await chip(vikram, body, "👍 2").focus();
    await expect(vikram.getByRole("tooltip")).toContainText("Priya");
    await expect(chip(vikram, body, "👍 2")).toHaveAccessibleDescription(/Priya/);

    // A second emoji is its own chip, and chips keep the order they first appeared in.
    await react(vikram, body, "🎉");
    await expect(chip(priya, body, "🎉 1")).toBeVisible({ timeout: 3_000 });
    await expect(reactions(priya, body).getByRole("button")).toHaveCount(2);

    // Removing: Priya clicks her highlighted chip; Vikram's count drops, the emoji with none goes.
    await chip(priya, body, "👍 2").click();
    await expect(chip(vikram, body, "👍 1")).toBeVisible({ timeout: 3_000 });
    await chip(vikram, body, "🎉 1").click();
    await expect(chip(priya, body, "🎉 1")).toBeHidden({ timeout: 3_000 });
  });

  test("AC-46 · a reaction survives a reload and is read back under RLS", async ({ browser }) => {
    const { vikram, priya, channel, body } = await sharedChannel(browser);
    await priya.goto(channelPath(channel.id));
    await live(priya);
    const stored = priya.waitForResponse(
      (response) => response.url().includes("/reactions/") && response.request().method() === "PUT",
    );
    await react(priya, body, "🔥");
    await expect(chip(priya, body, "🔥 1")).toBeVisible();
    expect((await stored).status()).toBe(204);
    await priya.reload();
    await expect(chip(priya, body, "🔥 1")).toHaveAttribute("aria-pressed", "true");
    await vikram.goto(channelPath(channel.id));
    await expect(chip(vikram, body, "🔥 1")).toHaveAttribute("aria-pressed", "false");
  });

  test("AC-46 · reactions work in the thread panel and show on the channel list live", async ({
    browser,
  }) => {
    const { vikram, priya, channel, message, body } = await sharedChannel(browser);
    const reply = `reply ${stamp()}`;
    await postMessage(vikram, channel.id, reply, message.id);
    await vikram.goto(channelPath(channel.id));
    await priya.goto(`${channelPath(channel.id)}?thread=${message.id}`);
    await live(vikram);
    await live(priya);

    const thread = priya.getByRole("complementary", { name: "Thread" });
    await expect(thread.getByText(reply)).toBeVisible();
    await thread.locator("[data-message-id]", { hasText: reply }).hover();
    await thread
      .locator("[data-message-id]", { hasText: reply })
      .getByRole("button", { name: "Add reaction" })
      .click();
    await priya
      .getByRole("group", { name: "Choose a reaction" })
      .getByRole("button", { name: "✅" })
      .click();
    await expect(
      thread.locator("[data-message-id]", { hasText: reply }).getByRole("button", { name: "✅ 1" }),
    ).toBeVisible();

    // The parent in the channel list, reacted to from the thread panel's copy.
    await thread.locator("[data-message-id]", { hasText: body }).hover();
    await thread
      .locator("[data-message-id]", { hasText: body })
      .getByRole("button", { name: "Add reaction" })
      .click();
    await priya
      .getByRole("group", { name: "Choose a reaction" })
      .getByRole("button", { name: "👀" })
      .click();
    await expect(chip(vikram, body, "👀 1")).toBeVisible({ timeout: 3_000 });
  });

  test("AC-46 · a member who is only previewing a public channel sees reactions but can't add or toggle", async ({
    browser,
  }) => {
    const vikram = await seedPage(browser, "vikram@acme.test");
    const name = `rx-${crypto.randomUUID().slice(0, 8)}`;
    const created = await vikram.request.post(
      "/api/workspaces/b0000000-0000-4000-8000-000000000001/channels",
      {
        data: { name, visibility: "public" },
        headers: { origin: new URL(vikram.url()).origin },
      },
    );
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const text = `public ${stamp()}`;
    const message = await postMessage(vikram, id, text);
    await vikram.request.put(`/api/messages/${message.id}/reactions/${encodeURIComponent("👍")}`, {
      headers: { origin: new URL(vikram.url()).origin },
    });

    const priya = await seedPage(browser, "priya@acme.test");
    await priya.goto(channelPath(id));
    await expect(priya.getByRole("button", { name: "Join channel" })).toBeVisible();
    await expect(chip(priya, text, "👍 1")).toBeVisible();
    await expect(chip(priya, text, "👍 1")).toHaveAttribute("aria-disabled", "true");
    await row(priya, text).hover();
    await expect(row(priya, text).getByRole("button", { name: "Add reaction" })).toHaveCount(0);
    await chip(priya, text, "👍 1").click({ force: true });
    await expect(chip(priya, text, "👍 1")).toBeVisible();
    await vikram.goto(channelPath(id));
    await expect(chip(vikram, text, "👍 1")).toBeVisible();
  });

  test("AC-46 · someone who can't read the channel can't react by calling the API (404, nothing stored)", async ({
    browser,
  }) => {
    const { vikram, channel, message } = await sharedChannel(browser);
    const meera = await seedPage(browser, "meera@acme.test");
    const response = await meera.request.put(
      `/api/messages/${message.id}/reactions/${encodeURIComponent("👍")}`,
      { headers: { origin: new URL(meera.url()).origin } },
    );
    expect(response.status()).toBe(404);
    expect((await response.json()).error.code).toBe("message_not_found");
    await vikram.goto(channelPath(channel.id));
    await expect(reactions(vikram, "react ")).toHaveCount(0);
  });
});

test.describe("reactions accessibility @smoke", () => {
  for (const width of [360, 1280]) {
    test(`AC-46 · a message with reactions and the picker pass axe at ${width} px`, async ({
      browser,
    }) => {
      const vikram = await seedPage(browser, "vikram@acme.test", width);
      const channel = await privateChannel(vikram);
      await addMember(vikram, channel.id, PRIYA);
      const body = `axe ${stamp()}`;
      await postMessage(vikram, channel.id, body);
      await vikram.goto(channelPath(channel.id));
      await live(vikram);
      await react(vikram, body, "👍");
      await expect(chip(vikram, body, "👍 1")).toBeVisible();
      await chip(vikram, body, "👍 1").focus();
      await expect(vikram.getByRole("tooltip")).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);

      if (isNarrow(vikram)) {
        // AC-105: the action sheet with its quick reactions.
        const sheet = await openActionSheet(row(vikram, body));
        await expect(sheet.getByRole("group", { name: "Quick reactions" })).toBeVisible();
        await expectNoSeriousA11yViolations(vikram);
        await vikram.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
      } else {
        await row(vikram, body).hover();
        await row(vikram, body).getByRole("button", { name: "Add reaction" }).click();
        await expect(vikram.getByRole("group", { name: "Choose a reaction" })).toBeVisible();
        await expectNoSeriousA11yViolations(vikram);
        await vikram.keyboard.press("Escape");
        await expect(vikram.getByRole("group", { name: "Choose a reaction" })).toBeHidden();
      }
      await expect(messages(vikram)).toBeVisible();
    });
  }
});
