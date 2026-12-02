import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { chooseMessageAction } from "./support/message-actions";
import {
  api,
  channelPath,
  live,
  messages,
  PRIYA,
  row,
  seedPage,
  sharedChannel,
  stamp,
  userWithChannels,
} from "./support/polish";

// Slice 12 · files and images (docs/plans/slice-12.md §3.4; AC-55, AC-56, AC-57). Each test has
// its own channel. The files are tiny, except the one that must be refused for its size.

// A 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const png = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });
const pdf = (name: string, text = "%PDF-1.4 hello") => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from(text),
});

const fileInput = (page: Page) => page.locator('form input[type="file"]').last();
const pending = (page: Page) => page.getByRole("list", { name: "Files to send" });
const sendButton = (page: Page) => page.getByRole("button", { name: "Send", exact: true }).last();
const filesOf = (page: Page, text: string) => row(page, text).getByRole("list", { name: "Files" });

async function attach(page: Page, ...files: ReturnType<typeof png>[]) {
  await fileInput(page).setInputFiles(files);
}

async function sendWith(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: /^(Message |Reply)/ }).last();
  if (text) await box.fill(text);
  await expect(sendButton(page)).toBeEnabled({ timeout: 15_000 });
  await sendButton(page).click();
}

/** Drops files on the composer the way the browser does: a `drop` event carrying a DataTransfer. */
async function drop(page: Page, files: ReturnType<typeof png>[]) {
  await page.evaluate(
    (list) => {
      const data = new DataTransfer();
      for (const f of list)
        data.items.add(
          new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, {
            type: f.type,
          }),
        );
      const target = document.querySelector("form:has(textarea)")!;
      target.dispatchEvent(new DragEvent("dragenter", { dataTransfer: data, bubbles: true }));
      target.dispatchEvent(
        new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true }),
      );
      target.dispatchEvent(
        new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }),
      );
    },
    files.map((f) => ({ name: f.name, type: f.mimeType, b64: f.buffer.toString("base64") })),
  );
}

async function paste(page: Page, file: ReturnType<typeof png>) {
  await page
    .getByRole("textbox", { name: /^Message / })
    .last()
    .focus();
  await page.evaluate(
    (f) => {
      const data = new DataTransfer();
      data.items.add(
        new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }),
      );
      document.activeElement!.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    { name: file.name, type: file.mimeType, b64: file.buffer.toString("base64") },
  );
}

test.describe("files @smoke", () => {
  test("AC-55 · the picker uploads with progress, Send posts, a second browser sees the files live (AC-56 card and preview)", async ({
    browser,
  }) => {
    const { vikram, priya, channel } = await sharedChannel(browser);
    await vikram.goto(channelPath(channel.id));
    await priya.goto(channelPath(channel.id));
    await live(vikram);
    await live(priya);

    // Slow the upload down so its progress is on screen.
    await vikram.route("**/storage/v1/object/upload/sign/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await attach(vikram, png("shot.png"), pdf("plan.pdf"));
    await expect(pending(vikram).getByText("shot.png")).toBeVisible();
    await expect(vikram.getByRole("progressbar", { name: "Uploading plan.pdf" })).toBeVisible();
    await expect(vikram.getByText("Waiting for uploads")).toBeVisible();
    await expect(pending(vikram).getByRole("button", { name: "Remove shot.png" })).toBeVisible();
    await expect(sendButton(vikram)).toBeEnabled({ timeout: 15_000 });

    const text = `with files ${stamp()}`;
    await sendWith(vikram, text);

    for (const page of [vikram, priya]) {
      await expect(row(page, text)).toBeVisible({ timeout: 5_000 });
      await expect(
        filesOf(page, text).getByRole("button", { name: "Open shot.png" }),
      ).toBeVisible();
      await expect(filesOf(page, text).getByText("plan.pdf")).toBeVisible();
      await expect(filesOf(page, text).getByText("14 B")).toBeVisible();
      await expect(
        filesOf(page, text).getByRole("link", { name: "Download plan.pdf" }),
      ).toBeVisible();
    }
    // The composer is empty again.
    await expect(pending(vikram)).toHaveCount(0);
    // The preview really loaded as an image.
    await expect
      .poll(() =>
        filesOf(priya, text)
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(1);
  });

  test("AC-56 · a preview opens full size in a dialog that Esc closes; a card downloads the file", async ({
    browser,
  }) => {
    const { vikram, channel } = await sharedChannel(browser);
    await vikram.goto(channelPath(channel.id));
    await live(vikram);
    await attach(vikram, png("big.png"), pdf("notes.pdf", "%PDF-1.4 download me"));
    const text = `viewer ${stamp()}`;
    await sendWith(vikram, text);

    await filesOf(vikram, text).getByRole("button", { name: "Open big.png" }).click();
    const dialog = vikram.getByRole("dialog", { name: "big.png" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("img", { name: "big.png" })).toBeVisible();
    await vikram.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(filesOf(vikram, text).getByRole("button", { name: "Open big.png" })).toBeFocused();

    const download = vikram.waitForEvent("download");
    await filesOf(vikram, text).getByRole("link", { name: "Download notes.pdf" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("notes.pdf");
    const { readFile } = await import("node:fs/promises");
    expect((await readFile(await file.path()!)).toString()).toBe("%PDF-1.4 download me");
  });

  test("AC-55 · drag and drop and paste attach files too; a file can be removed before sending", async ({
    browser,
  }) => {
    const { vikram, channel } = await sharedChannel(browser);
    await vikram.goto(channelPath(channel.id));
    await live(vikram);

    await drop(vikram, [pdf("dropped.pdf")]);
    await expect(pending(vikram).getByText("dropped.pdf")).toBeVisible();
    await paste(vikram, png("pasted.png"));
    await expect(pending(vikram).getByText("pasted.png")).toBeVisible();

    await pending(vikram).getByRole("button", { name: "Remove dropped.pdf" }).click();
    await expect(pending(vikram).getByText("dropped.pdf")).toHaveCount(0);

    // A files-only message: no text at all.
    await expect(sendButton(vikram)).toBeEnabled({ timeout: 15_000 });
    await sendButton(vikram).click();
    await expect(messages(vikram).getByRole("button", { name: "Open pasted.png" })).toBeVisible();
    await expect(messages(vikram).getByText("dropped.pdf")).toHaveCount(0);
  });

  test("AC-55 · a file over 25 MB is refused by name and never uploaded; more than 10 files is refused too", async ({
    browser,
  }) => {
    // A person made for this test: ten waiting uploads count toward the cap of 30 per person.
    const { page: vikram, channels } = await userWithChannels(browser, "bulk", 1);
    await vikram.goto(channelPath(channels[0].id));
    await live(vikram);
    let uploads = 0;
    await vikram.route("**/storage/v1/object/upload/sign/**", async (route) => {
      uploads += 1;
      await route.continue();
    });

    await fileInput(vikram).setInputFiles({
      name: "huge.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(26 * 1024 * 1024, 1),
    });
    await expect(
      vikram.getByRole("alert").filter({ hasText: "huge.bin is larger than 25 MB." }),
    ).toBeVisible();
    await expect(pending(vikram)).toHaveCount(0);

    await fileInput(vikram).setInputFiles(
      Array.from({ length: 12 }, (_, i) => pdf(`many-${i}.pdf`)),
    );
    await expect(
      vikram.getByRole("alert").filter({ hasText: "You can attach up to 10 files." }),
    ).toBeVisible();
    await expect(pending(vikram).getByRole("listitem")).toHaveCount(10);
    await expect(sendButton(vikram)).toBeEnabled({ timeout: 20_000 });
    expect(uploads).toBe(10);
  });

  test("AC-55 · files work in a thread reply and in a direct message", async ({ browser }) => {
    const { vikram, channel, body } = await sharedChannel(browser);
    await vikram.goto(channelPath(channel.id));
    await live(vikram);
    await row(vikram, body).hover();
    await row(vikram, body).getByRole("button", { name: "Reply in thread" }).click();
    const thread = vikram.getByRole("complementary", { name: "Thread" });
    await thread.locator('input[type="file"]').setInputFiles(pdf("reply.pdf"));
    await expect(thread.getByRole("button", { name: "Send" })).toBeEnabled({ timeout: 15_000 });
    await thread.getByRole("textbox", { name: "Reply" }).fill(`reply ${stamp()}`);
    await thread.getByRole("button", { name: "Send" }).click();
    await expect(thread.getByRole("link", { name: "Download reply.pdf" })).toBeVisible();

    const started = await api(
      vikram,
      `/api/workspaces/${"b0000000-0000-4000-8000-000000000001"}/dms`,
      { userIds: [PRIYA] },
    );
    const dm = (await started.json()) as { id: string };
    await vikram.goto(channelPath(dm.id));
    await expect(vikram.getByRole("textbox", { name: "Message Priya" })).toBeVisible();
    await attach(vikram, pdf("dm.pdf"));
    await sendWith(vikram, "");
    await expect(vikram.getByRole("link", { name: "Download dm.pdf" })).toBeVisible();
  });

  test("AC-57 · only readers open a file: a non-member's direct URL fails, and so does anyone's once the message is deleted", async ({
    browser,
  }) => {
    const { vikram, priya, channel } = await sharedChannel(browser);
    await vikram.goto(channelPath(channel.id));
    await live(vikram);
    await attach(vikram, pdf("secret.pdf"));
    const text = `secret ${stamp()}`;
    await sendWith(vikram, text);
    const link = filesOf(vikram, text).getByRole("link", { name: "Download secret.pdf" });
    const href = (await link.getAttribute("href"))!;
    expect(href).toMatch(/^\/api\/attachments\/[0-9a-f-]{36}\/content$/);

    // Priya is a member: the direct URL works. Arjun (admin) isn't in the private channel: 404.
    expect((await priya.request.get(href, { maxRedirects: 0 })).status()).toBe(302);
    const arjun = await seedPage(browser, "arjun@acme.test");
    expect((await arjun.request.get(href, { maxRedirects: 0 })).status()).toBe(404);
    const meera = await seedPage(browser, "meera@acme.test");
    expect((await meera.request.get(href, { maxRedirects: 0 })).status()).toBe(404);

    // Deleting the message deletes its files.
    await chooseMessageAction(row(vikram, text), "Delete message");
    await vikram
      .getByRole("dialog", { name: "Delete message?" })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(row(vikram, text)).toHaveCount(0);
    expect((await priya.request.get(href, { maxRedirects: 0 })).status()).toBe(404);
  });

  for (const width of [360, 1280]) {
    test(`NFR-06 · files in the composer, in a message and in the viewer pass axe at ${width} px`, async ({
      browser,
    }) => {
      const { vikram, channel } = await sharedChannel(browser);
      await vikram.setViewportSize({ width, height: 800 });
      await vikram.goto(channelPath(channel.id));
      await live(vikram);
      await attach(vikram, png("axe.png"), pdf("axe.pdf"));
      await expect(pending(vikram).getByText("axe.pdf")).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);
      await expect(sendButton(vikram)).toBeEnabled({ timeout: 15_000 });

      await fileInput(vikram).setInputFiles({
        name: "toobig.bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.alloc(26 * 1024 * 1024, 1),
      });
      await expect(
        vikram.getByRole("alert").filter({ hasText: "larger than 25 MB" }),
      ).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);

      const text = `axe files ${stamp()}`;
      await sendWith(vikram, text);
      await expect(
        filesOf(vikram, text).getByRole("link", { name: "Download axe.pdf" }),
      ).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);

      await filesOf(vikram, text).getByRole("button", { name: "Open axe.png" }).click();
      await expect(vikram.getByRole("dialog", { name: "axe.png" })).toBeVisible();
      await expectNoSeriousA11yViolations(vikram);
    });
  }
});
