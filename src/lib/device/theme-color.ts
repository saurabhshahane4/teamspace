import type { Viewport } from "next";
import tokens from "../../../design/tokens.json";
import type { Theme } from "@/lib/contracts/settings";

// AC-109 · the viewport and the browser's colour (ADR-0028). The colour is the `chrome` token, the
// backdrop behind the top bar and the narrow app bar, read from design/tokens.json so no colour is
// written here by hand.

const chrome = tokens.color.find((token) => token.name === "chrome")!.value as {
  light: string;
  dark: string;
};

/**
 * The root layout's viewport, apart from the colour (which follows the person's theme):
 * `viewport-fit=cover` lets the frame pad by `env(safe-area-inset-*)`, and
 * `interactive-widget=resizes-content` shrinks the layout when the on-screen keyboard opens, so the
 * composer stays above it (AC-106). Zoom stays allowed (WCAG 1.4.4).
 */
export const VIEWPORT = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
} as const satisfies Viewport;

/** The chrome colour of the light or dark theme. */
export function themeColorFor(theme: "light" | "dark"): string {
  return chrome[theme];
}

/**
 * `theme-color` for a theme choice (ADR-0021): one colour for a chosen Light or Dark; for Match
 * system, one per colour scheme so the browser picks.
 */
export function themeColors(theme: Theme): { media?: string; color: string }[] {
  if (theme !== "system") return [{ color: themeColorFor(theme) }];
  return [
    { media: "(prefers-color-scheme: light)", color: chrome.light },
    { media: "(prefers-color-scheme: dark)", color: chrome.dark },
  ];
}

/** Keeps the browser's colour with the theme shown, after a change without a reload (AC-68). */
export function applyThemeColor(doc: Document, shown: "light" | "dark") {
  const metas = doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  for (const meta of metas) {
    meta.content = themeColorFor(shown);
    meta.removeAttribute("media");
  }
}
