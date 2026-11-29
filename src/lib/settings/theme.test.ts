import { describe, expect, it } from "vitest";
import { themeScript } from "@/app/theme-script";
import {
  DENSITY_COOKIE,
  THEME_COOKIE,
  cookieString,
  documentAttributes,
  parseDensity,
  parseTheme,
  resolveTheme,
} from "./theme";

// AC-68 · the theme and spacing choice, the cookies that mirror it and the attributes the server
// writes on <html> (ADR-0021). Pure functions, so nothing here needs a browser.

describe("parseTheme and parseDensity", () => {
  it("AC-68 c1 · accept the three themes and two densities, and fall back to the defaults", () => {
    expect(["system", "light", "dark"].map(parseTheme)).toEqual(["system", "light", "dark"]);
    expect(["comfortable", "compact"].map(parseDensity)).toEqual(["comfortable", "compact"]);
    for (const bad of [undefined, null, "", "purple", "DARK", "dark ", "<script>"]) {
      expect(parseTheme(bad)).toBe("system");
      expect(parseDensity(bad)).toBe("comfortable");
    }
  });
});

describe("documentAttributes", () => {
  it("AC-68 c3 · light and dark are written as data-theme on the server, so there is no flash", () => {
    expect(documentAttributes("dark", "compact")).toEqual({
      "data-theme": "dark",
      "data-theme-mode": "dark",
      "data-density": "compact",
    });
    expect(documentAttributes("light", "comfortable")).toMatchObject({ "data-theme": "light" });
  });

  it("AC-68 c3 · match system leaves data-theme to the inline script and says so in data-theme-mode", () => {
    const attributes = documentAttributes("system", "comfortable");
    expect(attributes).not.toHaveProperty("data-theme");
    expect(attributes["data-theme-mode"]).toBe("system");
  });

  it("AC-68 c3 · an unreadable cookie value is match system and comfortable", () => {
    expect(documentAttributes(parseTheme("evil"), parseDensity("evil"))).toEqual({
      "data-theme-mode": "system",
      "data-density": "comfortable",
    });
  });
});

describe("resolveTheme", () => {
  it("AC-68 c2 · system follows the browser's setting; light and dark don't", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("cookieString", () => {
  it("AC-68 c4 · is a year-long, site-wide, SameSite=Lax cookie with a value that can't break out", () => {
    expect(cookieString(THEME_COOKIE, "dark")).toBe(
      "ts-theme=dark; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(cookieString(DENSITY_COOKIE, "compact")).toContain("ts-density=compact");
    // only known values are ever written, so a stray `;` can't add attributes
    expect(cookieString(THEME_COOKIE, "dark; Domain=evil.example")).toContain("ts-theme=system");
  });
});

describe("themeScript (ADR-0021, security rule 7)", () => {
  function run(mode: string | undefined, dark: boolean) {
    const listeners: Array<() => void> = [];
    const root = { dataset: { themeMode: mode } as Record<string, string | undefined> };
    const matchMedia = () => ({
      matches: dark,
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    });
    new Function("document", "window", themeScript)({ documentElement: root }, { matchMedia });
    return { root, listeners };
  }

  it("AC-68 c3 · match system sets data-theme from the system setting and listens for changes", () => {
    expect(run("system", true).root.dataset.theme).toBe("dark");
    expect(run("system", false).root.dataset.theme).toBe("light");
    expect(run(undefined, true).root.dataset.theme).toBe("dark");
    expect(run("system", true).listeners).toHaveLength(1);
  });

  it("AC-68 c3 · a server-chosen theme is left alone, whatever the system says", () => {
    const light = run("light", true);
    expect(light.root.dataset.theme).toBeUndefined();
    expect(light.listeners).toHaveLength(0);
    expect(run("dark", false).root.dataset.theme).toBeUndefined();
  });

  it("AC-68 c5 · is plain script text with no HTML in it", () => {
    expect(themeScript).not.toMatch(/innerHTML|document\.write|<\//);
  });
});
