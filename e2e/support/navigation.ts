import type { Page } from "@playwright/test";

// AC-28 · catching the blank screen of a client navigation through /w/:id, whose redirect() makes
// Next.js render nothing in the page's place until the channel's server render arrives.

/**
 * Records every navigation request for `pathname` (a page load or a router fetch), leaving out
 * Link prefetches: the rail's Home link prefetches /w/:id without navigating there.
 */
export function watchNavigationsTo(page: Page, pathname: string) {
  const seen: string[] = [];
  page.on("request", (request) => {
    const headers = request.headers();
    if (headers["next-router-prefetch"] || headers["next-router-segment-prefetch"]) return;
    if (new URL(request.url()).pathname === pathname) seen.push(request.url());
  });
  return () => seen;
}

/**
 * Starts counting the moments the app frame is missing its rail or its channel sidebar. A
 * MutationObserver sees every React commit, so a commit that renders nothing in the page's place
 * counts even when the next one follows within a frame. Read the count with frameGaps.
 */
export async function watchFrame(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __frameGaps: number };
    w.__frameGaps = 0;
    const check = () => {
      const rail = document.querySelector("[data-app-rail]");
      const sidebar = document.querySelector("aside [data-sidebar-item]");
      if (!rail || !sidebar) w.__frameGaps += 1;
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
  });
}

export async function frameGaps(page: Page) {
  return page.evaluate(() => (window as unknown as { __frameGaps: number }).__frameGaps);
}
