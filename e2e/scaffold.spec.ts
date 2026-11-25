import { expect, test } from "@playwright/test";
import { THEMES, VIEWPORT_WIDTHS, expectNoSeriousA11yViolations } from "./support/a11y";

// Checks the Slice 0 scaffold: theme before paint, self-hosted fonts, axe. No AC applies.
test.describe("scaffold @smoke", () => {
  for (const colorScheme of THEMES) {
    test(`theme · sets data-theme="${colorScheme}" from the system setting without the app's JavaScript`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      // Block every bundle so React never runs: only the inline script in <head> can set it.
      await page.route("**/_next/static/**/*.js", (route) => route.abort());
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    });
  }

  test("fonts · IBM Plex comes from our own origin, never from Google", async ({ page }) => {
    const googleRequests: string[] = [];
    page.on("request", (request) => {
      if (/fonts\.(googleapis|gstatic)\.com/.test(request.url()))
        googleRequests.push(request.url());
    });
    await page.goto("/");
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((font) => font.status === "loaded")
        .map((font) => font.family.replaceAll('"', ""));
    });
    expect(loaded).toContain("IBM Plex Sans");
    expect(googleRequests).toEqual([]);
  });

  for (const colorScheme of THEMES) {
    for (const width of VIEWPORT_WIDTHS) {
      test(`a11y · home page has no serious or critical axe violations (${colorScheme}, ${width} px)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme });
        await page.goto("/");
        await expectNoSeriousA11yViolations(page);
      });
    }
  }
});
