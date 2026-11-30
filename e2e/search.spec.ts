import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import {
  channelPath,
  live,
  messages,
  postMessage,
  requesterPage,
  seedPage,
  sidebar,
  userWithChannels,
  WORKSPACE,
} from "./support/polish";
import {
  resultLink,
  resultsList,
  searchField,
  searchFor,
  searchPath,
  seedHistory,
  switcher,
  switcherField,
} from "./support/search";
import { createUser, unique } from "./support/users";
import { signInAs } from "./support/join-requests";

// Slice 10 · search and the quick switcher (docs/plans/slice-10.md §3.4; AC-48, AC-49, AC-50).
// Every test makes its own users and channels: the seed users share the posting rate limit and
// read state across workers. Words are made unique per test, so searches never meet other tests.

const word = () => unique("quokka");
const newest = async (page: Page) => resultsList(page).getByRole("listitem").allInnerTexts();
const noResults = (page: Page) => page.getByText(/^No messages match/);

/** Scrolls the open conversation's list until `check` holds (older or newer pages load on demand). */
async function scrollUntil(page: Page, to: "top" | "bottom", text: RegExp) {
  await expect
    .poll(
      async () => {
        await messages(page).evaluate((el, where) => {
          el.scrollTop = where === "top" ? 0 : el.scrollHeight;
        }, to);
        return messages(page).locator("[data-message-id]", { hasText: text }).count();
      },
      { timeout: 25_000, intervals: [250, 500, 1000] },
    )
    .toBe(1);
}

test.describe("search @smoke", () => {
  test("AC-48 c1 · finds words newest first, narrows with in: and from:, and shows nothing of someone else's private channel", async ({
    browser,
  }) => {
    const { user, page, channels } = await userWithChannels(browser, "Srch", 2);
    const [one, two] = channels;
    const w = word();
    await postMessage(page, one.id, `${w} first in one`);
    await postMessage(page, two.id, `${w} second in two`);
    await postMessage(page, one.id, `${w} third in one`);

    await searchFor(page, `${w} `);
    await expect(resultsList(page).getByRole("listitem")).toHaveCount(3);
    const texts = await newest(page);
    expect(texts[0]).toContain("third in one");
    expect(texts[1]).toContain("second in two");
    expect(texts[2]).toContain("first in one");
    expect(texts[0]).toContain(`#${one.name}`);
    expect(texts[0]).toContain(user.name);

    await searchFor(page, `${w} in:#${one.name} `);
    await expect(resultsList(page).getByRole("listitem")).toHaveCount(2);
    await expect(resultsList(page)).not.toContainText("second in two");

    await searchFor(page, `${w} from:@${user.name} `);
    await expect(resultsList(page).getByRole("listitem")).toHaveCount(3);
    await searchFor(page, `${w} from:@nobodyatall `);
    await expect(noResults(page)).toBeVisible();

    // A member who isn't in either private channel finds nothing: not the words, not that they exist.
    const other = await requesterPage(browser, "Srchother");
    await searchFor(other.page, `${w} `);
    await expect(noResults(other.page)).toBeVisible();
    await expect(other.page.getByText(one.name)).toHaveCount(0);
  });

  test("AC-48 c2 · the word being typed matches by prefix, a phrase matches in order, and a deleted or edited message follows its current text", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Srchtext", 1);
    const w = word();
    await postMessage(page, channels[0].id, `${w} launching the deployment plan`);
    const edited = await postMessage(page, channels[0].id, `${w} original wording`);
    const removed = await postMessage(page, channels[0].id, `${w} short lived words`);

    await searchFor(page, `${w} deploy`); // "deploy" is still being typed
    await expect(resultsList(page).getByRole("listitem")).toHaveCount(1);
    // The matched words are marked
    await expect(resultsList(page).locator("mark")).toContainText([w, "deployment"]);
    await searchFor(page, `"deployment plan" ${w} `);
    await expect(resultsList(page).getByRole("listitem")).toHaveCount(1);
    await searchFor(page, `"plan deployment" ${w} `);
    await expect(noResults(page)).toBeVisible();

    const origin = new URL(page.url()).origin;
    const patch = await page.request.patch(`/api/messages/${edited.id}`, {
      data: { body: `${w} rewritten wording` },
      headers: { origin },
    });
    expect(patch.ok()).toBe(true);
    const del = await page.request.delete(`/api/messages/${removed.id}`, { headers: { origin } });
    expect(del.ok()).toBe(true);
    await searchFor(page, `${w} original `);
    await expect(noResults(page)).toBeVisible();
    await searchFor(page, `${w} rewritten `);
    await expect(resultsList(page).getByRole("listitem")).toHaveCount(1);
    await searchFor(page, `${w} lived `);
    await expect(noResults(page)).toBeVisible();
  });

  test("AC-48 c3 · odd input is only text, filters alone ask for a word, and the empty page invites a search", async ({
    browser,
  }) => {
    const { page } = await userWithChannels(browser, "Srchodd", 1);
    await page.goto(searchPath());
    await expect(
      page.getByText("Search finds messages in channels and conversations you can read."),
    ).toBeVisible();
    for (const text of [
      `'; drop table message; --`,
      `a & b | !c :* (d) <->`,
      `\\ % _`,
      `"unclosed`,
    ]) {
      await searchField(page).fill(text);
      await searchField(page).press("Enter");
      await expect(page.getByText("Couldn't search.")).toHaveCount(0);
    }
    await searchFor(page, "in:#general ");
    await expect(page.getByText("Add a word to search for.")).toBeVisible();
  });

  test("AC-48 c4 · the sidebar's Search link opens the search page", async ({ browser }) => {
    const { page, channels } = await userWithChannels(browser, "Srchlink", 1);
    await page.goto(channelPath(channels[0].id));
    await live(page);
    await sidebar(page).getByRole("link", { name: "Search" }).click();
    await expect(page).toHaveURL(searchPath());
    await expect(searchField(page)).toBeFocused();
  });

  test("AC-45 c1 · a conversation's words are found by its two people and by nobody else", async ({
    browser,
  }) => {
    const a = createUser("Srcha", WORKSPACE);
    const b = createUser("Srchb", WORKSPACE);
    const admin = await seedPage(browser, "arjun@acme.test");
    const ctxA = await browser.newContext();
    const pageA = await ctxA.newPage();
    await signInAs(pageA, a.email);
    const ctxB = await browser.newContext();
    const pageB = await ctxB.newPage();
    await signInAs(pageB, b.email);

    const started = await pageA.request.post(`/api/workspaces/${WORKSPACE}/dms`, {
      data: { userIds: [b.id] },
      headers: { origin: new URL(pageA.url()).origin },
    });
    expect(started.ok()).toBe(true);
    const dm = (await started.json()) as { id: string };
    const w = word();
    await postMessage(pageA, dm.id, `${w} only for the two of us`);

    await searchFor(pageB, `${w} `);
    await expect(resultsList(pageB).getByRole("listitem")).toHaveCount(1);
    // A conversation is named by the other person, with the people icon, never "dm-…".
    await expect(resultsList(pageB)).toContainText(a.name);
    await searchFor(pageA, `${w} `);
    await expect(resultsList(pageA).getByRole("listitem")).toHaveCount(1);
    // An admin who isn't in it gets nothing (no override).
    await searchFor(admin, `${w} `);
    await expect(noResults(admin)).toBeVisible();
  });

  test("AC-49 c1 · a result beyond the first 50 opens at that message, highlighted and in view, and paging still works both ways", async ({
    browser,
  }) => {
    const { user, page, channels } = await userWithChannels(browser, "Jump", 1);
    const w = word();
    seedHistory(channels[0].id, user.id, 120, { at: 60, body: `ancient ${w} treasure` });

    await searchFor(page, `${w} `);
    await resultLink(page, /ancient/).click();
    await expect(page).toHaveURL(new RegExp(`/c/${channels[0].id}\\?at=[0-9a-f-]{36}`));
    await live(page);

    const target = page.locator("[data-search-target]");
    await expect(target).toHaveCount(1);
    await expect(target).toContainText(`ancient ${w} treasure`);
    await expect(target).toBeInViewport();
    // It is not the latest page: the newest message hasn't loaded, nor the oldest.
    await expect(
      messages(page).locator("[data-message-id]", { hasText: /filler message 120(?!\d)/ }),
    ).toHaveCount(0);
    await expect(
      messages(page).locator("[data-message-id]", { hasText: /filler message 1(?!\d)/ }),
    ).toHaveCount(0);

    // Older messages load when scrolling up (AC-19), newer ones when scrolling down (AC-27).
    await scrollUntil(page, "top", /filler message 1(?!\d)/);
    await scrollUntil(page, "bottom", /filler message 120(?!\d)/);
  });

  test("AC-49 c2 · a thread reply opens its thread with the reply highlighted", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Jumpreply", 1);
    const w = word();
    const parent = await postMessage(page, channels[0].id, `parent of the thread`);
    const reply = await postMessage(
      page,
      channels[0].id,
      `a reply ${w} deep in the thread`,
      parent.id,
    );

    await searchFor(page, `${w} `);
    await expect(resultsList(page)).toContainText("Reply in thread");
    await resultLink(page, /deep in the thread/).click();
    await expect(page).toHaveURL(new RegExp(`thread=${parent.id}`));
    await expect(page).toHaveURL(new RegExp(`reply=${reply.id}`));
    const panel = page.getByRole("complementary", { name: "Thread" });
    await expect(panel).toBeVisible();
    const target = panel.locator("[data-search-target]");
    await expect(target).toContainText(`a reply ${w} deep in the thread`);
    await expect(target).toBeInViewport();
    // The channel list behind it is opened around the parent.
    await expect(
      messages(page).locator("[data-message-id]", { hasText: "parent of the thread" }),
    ).toBeVisible();
  });

  test("AC-49 c3 · a link to a message that was deleted still opens the conversation", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Jumpgone", 1);
    const message = await postMessage(page, channels[0].id, "soon gone");
    const origin = new URL(page.url()).origin;
    await page.request.delete(`/api/messages/${message.id}`, { headers: { origin } });
    await page.goto(`${channelPath(channels[0].id)}?at=${message.id}`);
    await live(page);
    await expect(page.locator("[data-search-target]")).toHaveCount(0);
    await expect(messages(page)).toBeVisible();
  });

  test("AC-48 c5 · NFR-06 · SCR-08 has no serious accessibility violations at 360 and 1280 px", async ({
    browser,
  }) => {
    for (const width of [360, 1280]) {
      const { page, channels, user } = await userWithChannels(browser, "Srchaxe", 1);
      await page.setViewportSize({ width, height: 800 });
      const w = word();
      await postMessage(page, channels[0].id, `${w} accessible result`);
      void user;
      await page.goto(searchPath());
      await expectNoSeriousA11yViolations(page); // the start state
      await searchFor(page, `${w} `);
      await expect(resultsList(page).getByRole("listitem")).toHaveCount(1);
      await expectNoSeriousA11yViolations(page); // results
      await searchFor(page, `${w}zzz `);
      await expect(noResults(page)).toBeVisible();
      await expectNoSeriousA11yViolations(page); // no results
    }
  });
});

test.describe("quick switcher @smoke", () => {
  test("AC-50 c1 · Ctrl/⌘+K, type, arrows and Enter open a channel; the combobox and listbox are wired for screen readers", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Switch", 2);
    const [one, two] = channels;
    await page.goto(channelPath(one.id));
    await live(page);

    await page.keyboard.press("ControlOrMeta+k");
    await expect(switcher(page)).toBeVisible();
    const field = switcherField(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-expanded", "true");
    await expect(field).toHaveAttribute("aria-autocomplete", "list");

    await field.fill(two.name);
    const option = switcher(page).getByRole("option", { name: new RegExp(`^${two.name}`) });
    await expect(option).toHaveCount(1);
    await expect(option).toHaveAttribute("aria-selected", "true");
    // The field points at the highlighted option, so a screen reader reads it as focus moves.
    const active = await field.getAttribute("aria-activedescendant");
    expect(active).toBeTruthy();
    await expect(page.locator(`#${active}`)).toHaveAttribute("role", "option");
    await expect(switcher(page).getByRole("listbox")).toBeVisible();
    // Results are announced.
    await expect(switcher(page).getByRole("status")).toContainText(/result/);

    await page.keyboard.press("ArrowDown"); // the next entry, which wraps to the same single match or to Search
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/c/${two.id}`));
    await expect(switcher(page)).toBeHidden();
  });

  test("AC-50 c2 · a person is found by any word of their name; Enter starts the conversation", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Switchp", 1);
    const person = createUser(unique("Zelda"), WORKSPACE);
    await page.goto(channelPath(channels[0].id));
    await live(page);

    await page.keyboard.press("ControlOrMeta+k");
    await switcherField(page).fill(person.name.slice(0, 8));
    const option = switcher(page).getByRole("option", { name: new RegExp(`^${person.name}`) });
    await expect(option).toHaveCount(1);
    await expect(switcher(page).getByRole("group", { name: "People" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("region", { name: `Messages in ${person.name}` })).toBeVisible();

    // The same person again: the existing conversation is listed as that, not as a new person.
    await page.keyboard.press("ControlOrMeta+k");
    await switcherField(page).fill(person.name.slice(0, 8));
    await expect(switcher(page).getByRole("group", { name: "Direct messages" })).toBeVisible();
    await expect(switcher(page).getByRole("group", { name: "People" })).toHaveCount(0);
  });

  test("AC-50 c3 · no match offers a search of messages, which opens SCR-08; Esc closes", async ({
    browser,
  }) => {
    const { page, channels } = await userWithChannels(browser, "Switchs", 1);
    await page.goto(channelPath(channels[0].id));
    await live(page);
    await page.keyboard.press("ControlOrMeta+k");
    const text = unique("nomatch");
    await switcherField(page).fill(text);
    await expect(switcher(page).getByRole("status")).toContainText("No matches");
    await expect(
      switcher(page).getByRole("option", { name: `Search messages for “${text}”` }),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/search\\?q=${text}`));

    await page.keyboard.press("ControlOrMeta+k");
    await expect(switcher(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(switcher(page)).toBeHidden();
  });

  test("AC-50 c4 · public channels the person hasn't joined are offered, and private ones they aren't in never are", async ({
    browser,
  }) => {
    const owner = await userWithChannels(browser, "Switchowner", 1);
    const hidden = owner.channels[0]; // private
    const pub = `pub-${unique("x")}`;
    const created = await owner.page.request.post(`/api/workspaces/${WORKSPACE}/channels`, {
      data: { name: pub, visibility: "public" },
      headers: { origin: new URL(owner.page.url()).origin },
    });
    expect(created.status()).toBe(201);

    const { page, channels } = await userWithChannels(browser, "Switchviewer", 1);
    await page.goto(channelPath(channels[0].id));
    await live(page);
    await page.keyboard.press("ControlOrMeta+k");
    await switcherField(page).fill(pub);
    await expect(
      switcher(page).getByRole("option", { name: new RegExp(`${pub}.*not joined`, "i") }),
    ).toBeVisible();
    await switcherField(page).fill(hidden.name);
    await expect(
      switcher(page).getByRole("option", { name: new RegExp(`^${hidden.name}`) }),
    ).toHaveCount(0);
  });

  test("AC-63 c1 · NFR-06 · the switcher has no serious accessibility violations at 360 and 1280 px", async ({
    browser,
  }) => {
    for (const width of [360, 1280]) {
      const { page, channels } = await userWithChannels(browser, "Switchaxe", 2);
      await page.setViewportSize({ width, height: 800 });
      await page.goto(channelPath(channels[0].id));
      await live(page);
      await page.keyboard.press("ControlOrMeta+k");
      await expect(switcher(page)).toBeVisible();
      await expectNoSeriousA11yViolations(page); // opened empty
      await switcherField(page).fill(channels[1].name);
      await expect(switcher(page).getByRole("option").first()).toBeVisible();
      await expectNoSeriousA11yViolations(page); // with matches
    }
  });
});
