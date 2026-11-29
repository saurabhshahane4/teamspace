import { DENSITIES, THEMES, type Density, type Theme } from "@/lib/contracts/settings";

// ADR-0021 · the theme and spacing choice, mirrored in cookies so the server can write the right
// attributes on <html> before first paint. Pure functions: the root layout, the cookie writer and
// the client sync all use them, and the tests need no browser.

export const THEME_COOKIE = "ts-theme";
export const DENSITY_COOKIE = "ts-density";
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** A theme from a cookie or a profile; anything unknown is the default, match system. */
export function parseTheme(value: string | null | undefined): Theme {
  return (THEMES as readonly string[]).includes(value ?? "") ? (value as Theme) : "system";
}

/** A density from a cookie or a profile; anything unknown is the default, comfortable. */
export function parseDensity(value: string | null | undefined): Density {
  return (DENSITIES as readonly string[]).includes(value ?? "")
    ? (value as Density)
    : "comfortable";
}

/** The theme that shows: match system follows the browser's setting. */
export function resolveTheme(theme: Theme, systemDark: boolean): "light" | "dark" {
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

/**
 * The attributes the server renders on <html>. A chosen theme is written as data-theme, so the
 * first paint is right; match system leaves data-theme to the inline script, which reads
 * data-theme-mode (ADR-0021).
 */
export function documentAttributes(theme: Theme, density: Density) {
  return {
    ...(theme === "system" ? {} : { "data-theme": theme }),
    "data-theme-mode": theme,
    "data-density": density,
  } as { "data-theme"?: "light" | "dark"; "data-theme-mode": Theme; "data-density": Density };
}

/**
 * `name=value; …` for `document.cookie`: a year, site-wide, SameSite=Lax, not HttpOnly (the browser
 * writes it too, so a choice applies at once). The value is parsed first, so only a known value is
 * ever written and a stray `;` can't add attributes.
 */
export function cookieString(name: string, value: string): string {
  const known = name === THEME_COOKIE ? parseTheme(value) : parseDensity(value);
  return `${name}=${known}; Path=/; Max-Age=${YEAR_SECONDS}; SameSite=Lax`;
}

export const COOKIE_MAX_AGE = YEAR_SECONDS;

/** Applies a choice to the live document: the attributes the server would have rendered. */
export function applyToDocument(
  root: HTMLElement,
  theme: Theme,
  density: Density,
  systemDark: boolean,
) {
  root.dataset.themeMode = theme;
  root.dataset.theme = resolveTheme(theme, systemDark);
  root.dataset.density = density;
}
