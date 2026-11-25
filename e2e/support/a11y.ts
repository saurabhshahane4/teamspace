import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

// ADR-0012: every MVP screen state is scanned at these widths, in both themes.
export const VIEWPORT_WIDTHS = [360, 768, 1280] as const;
export const THEMES = ["light", "dark"] as const;

/** ADR-0012: any serious or critical axe violation (WCAG 2.1 A and AA) fails the test. */
export async function expectNoSeriousA11yViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const blocking = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
  expect(blocking).toEqual([]);
}
