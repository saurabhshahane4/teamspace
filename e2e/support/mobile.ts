import { expect, type Locator, type Page } from "@playwright/test";

// Slice 21 · the phone and tablet frame (ADR-0028, SCR-22). From 768 to 1023 px the channel sidebar
// is a drawer behind the top bar's menu button; below 768 px each message has one "More actions"
// button that opens an action sheet. Slice 22 (ADR-0029): below 768 px a tab bar (Home, DMs,
// Activity, You) replaced the drawer; the sidebar's lists are on the Home tab, and every other
// screen has Back in the app bar.

/** Widths from ADR-0012 (tokens bp-tablet and bp-desktop). */
export const TABLET = 768;
export const DESKTOP = 1024;

const width = (page: Page) => page.viewportSize()?.width ?? 1280;

/** Below `tablet`: the app bar, the drawer and the action sheet. */
export const isNarrow = (page: Page) => width(page) < TABLET;

/** The menu button that opens the drawer (its name gains the unread mark: "Open sidebar …"). */
export const menuButton = (page: Page) => page.getByRole("button", { name: /^Open sidebar/ });
export const drawer = (page: Page) => page.getByRole("dialog", { name: "Sidebar" });
export const appBar = (page: Page) => page.locator("[data-app-bar]");

/** AC-110: the phone's tab bar, and one of its tabs by label. */
export const tabBar = (page: Page) => page.getByRole("navigation", { name: "Tabs" });
export const tab = (page: Page, label: "Home" | "DMs" | "Activity" | "You") =>
  tabBar(page).getByRole("link", { name: new RegExp(`^${label}`) });
/** AC-112: Back in the app bar on a phone's pushed screen ("Back to Home", "Back to DMs", …). */
export const backButton = (page: Page) => appBar(page).getByRole("link", { name: /^Back to / });
/** AC-111: the Home tab's main area (tiles and the sidebar's lists). */
export const home = (page: Page) => page.locator("[data-home]");

/**
 * Opens the phone's Home tab from wherever the page is: its tab, or Back then its tab (AC-112).
 */
export async function goHome(page: Page): Promise<Locator> {
  if (!(await tabBar(page).isVisible())) {
    await backButton(page).click();
    await expect(tabBar(page)).toBeVisible();
  }
  if ((await tab(page, "Home").getAttribute("aria-current")) !== "page") {
    await tab(page, "Home").click();
  }
  await expect(home(page)).toBeVisible();
  return home(page);
}

/**
 * Makes the channel sidebar reachable and returns where its links are: on a phone the Home tab
 * (Slice 22, AC-111); at tablet width the drawer from the top bar's menu button; from `desktop` up
 * the sidebar is always there (the page itself).
 */
export async function openSidebar(page: Page): Promise<Locator> {
  if (width(page) >= DESKTOP) return page.locator("aside").filter({ visible: true }).first();
  if (width(page) < TABLET) return goHome(page);
  await menuButton(page).click();
  await expect(drawer(page)).toBeVisible();
  return drawer(page);
}

/** The action sheet of a message (AC-105), from its "More actions" button. */
export async function openActionSheet(message: Locator) {
  await message.getByRole("button", { name: "More actions" }).click();
  const sheet = message.page().getByRole("dialog", { name: "Message actions" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * A finger held on `target` for `ms` (AC-105, MR-5): touch pointer events, as a phone sends them.
 * `move` shifts the finger by that many px half-way through (a scroll).
 */
export async function longPress(
  target: Locator,
  {
    ms = 650,
    move = 0,
    at = "row",
  }: { ms?: number; move?: number; at?: "row" | "first-line" } = {},
) {
  const box = await target.boundingBox();
  if (!box) throw new Error("longPress: the target isn't on screen");
  let x: number;
  let y: number;
  if (at === "first-line") {
    // An inline element (a link) can wrap: its bounding box then covers text that isn't it. Press
    // the middle of its first line box.
    const first = await target.evaluate((element) => {
      const rect = element.getClientRects()[0];
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    ({ x, y } = first);
  } else {
    // Away from the row's buttons and links: its left part, below the name line.
    x = box.x + Math.min(box.width / 2, 120);
    y = box.y + box.height - 6;
  }
  // The finger must land on the target (or inside it), or the test isn't testing what it says.
  const under = await target.evaluate(
    (element, point) => {
      const hit = document.elementFromPoint(point.x, point.y);
      return hit !== null && (hit === element || element.contains(hit));
    },
    { x, y },
  );
  if (!under)
    throw new Error(`longPress: (${Math.round(x)}, ${Math.round(y)}) isn't on the target`);
  const init = { pointerType: "touch", pointerId: 7, isPrimary: true, clientX: x, clientY: y };
  const point = target.page().locator(":root");
  await point.evaluate(
    (_root, { x, y, init }) => {
      const at = document.elementFromPoint(x, y);
      if (!at) throw new Error("longPress: nothing under the finger");
      (window as unknown as { __pressed: Element }).__pressed = at;
      at.dispatchEvent(new PointerEvent("pointerdown", { ...init, bubbles: true, buttons: 1 }));
    },
    { x, y, init },
  );
  if (move) {
    await target.page().waitForTimeout(ms / 3);
    await point.evaluate(
      (_root, { init, move }) => {
        const at = (window as unknown as { __pressed: Element }).__pressed;
        at.dispatchEvent(
          new PointerEvent("pointermove", {
            ...init,
            clientY: init.clientY - move,
            bubbles: true,
            buttons: 1,
          }),
        );
      },
      { init, move },
    );
  }
  await target.page().waitForTimeout(ms);
  await point.evaluate(
    (_root, { init }) => {
      const at = (window as unknown as { __pressed: Element }).__pressed;
      at.dispatchEvent(new PointerEvent("pointerup", { ...init, bubbles: true }));
    },
    { init },
  );
}
