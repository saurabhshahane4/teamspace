import { expect, type Locator } from "@playwright/test";

// Slice 16 · AC-80: Pin or Unpin, Copy link, Edit and Delete live in a message's "More actions"
// menu (docs/plans/slice-16.md §3.3). React, Reply in thread and Save stay on the bar itself.

/** Opens the message's "More actions" menu (hovering it first, as a mouse user would). */
export async function openMoreActions(message: Locator) {
  await message.hover();
  await message.getByRole("button", { name: "More actions" }).click();
  const menu = message.getByRole("menu", { name: "More actions" });
  await expect(menu).toBeVisible();
  return menu;
}

/** Runs one item of the message's "More actions" menu. */
export async function chooseMessageAction(message: Locator, name: string) {
  const menu = await openMoreActions(message);
  await menu.getByRole("menuitem", { name, exact: true }).click();
}
