import { expect, type Page } from "@playwright/test";
import { WORKSPACE } from "./join-requests";
import { sql } from "./users";

// Slice 10 · search and the quick switcher (docs/plans/slice-10.md §3.4). Tests own their users and
// channels; messages in bulk are written straight to the database the way the seed does, so the
// posting rate limit (api.md §5) isn't spent on set-up.

export const searchPath = (query?: string) =>
  `/w/${WORKSPACE}/search${query === undefined ? "" : `?q=${encodeURIComponent(query)}`}`;

/**
 * `count` messages in a channel of the test's own, oldest first, `old` being the body of the one at
 * seq `oldAt`. Everything else is "filler message n". The channel must have no messages yet.
 */
export function seedHistory(
  channelId: string,
  authorId: string,
  count: number,
  old: { at: number; body: string },
) {
  sql(`
    insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, created_at)
    select '${channelId}', '${authorId}', g, g,
           case when g = ${old.at} then '${old.body}' else 'filler message ' || g end,
           gen_random_uuid(), now() - make_interval(mins => ${count} - g + 1)
      from generate_series(1, ${count}) g;
    update public.channel set last_seq = ${count} where id = '${channelId}';`);
}

export const searchField = (page: Page) => page.getByRole("searchbox", { name: "Search messages" });
export const resultsList = (page: Page) => page.getByRole("list", { name: "Search results" });
export const resultLink = (page: Page, text: string | RegExp) =>
  resultsList(page).getByRole("link", { name: text });

/** Opens the search page and searches, waiting for the field to be ready. */
export async function searchFor(page: Page, query: string) {
  await page.goto(searchPath());
  await expect(searchField(page)).toBeVisible();
  await searchField(page).fill(query);
  await searchField(page).press("Enter");
  // Navigation waits for the server to render the results; setup, so it gets room on a busy machine.
  await expect(page).toHaveURL(/\/search\?q=/, { timeout: 15_000 });
}

export const switcher = (page: Page) => page.getByRole("dialog", { name: "Quick switcher" });
export const switcherField = (page: Page) =>
  switcher(page).getByRole("combobox", { name: "Go to a channel, conversation or person" });
