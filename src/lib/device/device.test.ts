import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { ICON_SIZES, iconColors } from "./icon";
import { themeColorFor, themeColors, VIEWPORT } from "./theme-color";

// AC-109 · fits the device and installs to the home screen (docs/plans/slice-21.md §3, ADR-0028).

const root = path.resolve(import.meta.dirname, "../../..");
const tokens = JSON.parse(readFileSync(path.join(root, "design/tokens.json"), "utf8")) as {
  color: { name: string; value: { light: string; dark: string } }[];
};
const chrome = tokens.color.find((c) => c.name === "chrome")!.value;
const globals = readFileSync(path.join(root, "src/app/globals.css"), "utf8");

describe("AC-109 · viewport and browser colour", () => {
  it("AC-109 c1 · the viewport covers the notch and lets the keyboard resize the content", () => {
    expect(VIEWPORT.viewportFit).toBe("cover");
    expect(VIEWPORT.interactiveWidget).toBe("resizes-content");
    expect(VIEWPORT.width).toBe("device-width");
    expect(VIEWPORT.initialScale).toBe(1);
    // Zoom stays allowed (WCAG 1.4.4): no maximumScale and no userScalable: false.
    expect(VIEWPORT).not.toHaveProperty("maximumScale");
    expect(VIEWPORT).not.toHaveProperty("userScalable");
  });

  it("AC-109 c2 · Match system gives the browser the chrome colour for each colour scheme", () => {
    expect(themeColors("system")).toEqual([
      { media: "(prefers-color-scheme: light)", color: chrome.light },
      { media: "(prefers-color-scheme: dark)", color: chrome.dark },
    ]);
  });

  it("AC-109 c3 · a chosen Light or Dark gives one colour, whatever the system says", () => {
    expect(themeColors("light")).toEqual([{ color: chrome.light }]);
    expect(themeColors("dark")).toEqual([{ color: chrome.dark }]);
    expect(themeColorFor("dark")).toBe(chrome.dark);
    expect(themeColorFor("light")).toBe(chrome.light);
  });
});

describe("AC-109 · home screen", () => {
  it("AC-109 c4 · the manifest opens standalone at / with the brand colours", () => {
    const m = manifest();
    expect(m.name).toBe("teamspace");
    expect(m.short_name).toBe("teamspace");
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.background_color).toBe(chrome.light);
    expect(m.theme_color).toBe(chrome.light);
  });

  it("AC-109 c5 · the manifest lists PNG icons of 192 and 512 px, and a maskable one", () => {
    const icons = manifest().icons ?? [];
    expect(ICON_SIZES).toEqual([192, 512]);
    for (const size of ICON_SIZES) {
      expect(icons).toContainEqual(
        expect.objectContaining({
          src: `/icon/${size}`,
          sizes: `${size}x${size}`,
          type: "image/png",
        }),
      );
    }
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it("AC-109 c6 · the icon is drawn from the colour tokens, not hard-coded colours", () => {
    const colors = iconColors();
    const value = (name: string) => tokens.color.find((c) => c.name === name)!.value.light;
    expect(colors).toEqual({
      background: value("chrome"),
      tile: value("accent"),
      mark: value("on-accent"),
    });
  });

  it("AC-109 c7 · no service worker is registered anywhere (MR-6)", () => {
    const files = readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(ts|tsx)$/.test(file) && !file.endsWith(".test.ts"))
      .map((file) => readFileSync(path.join(root, "src", file), "utf8"));
    expect(files.length).toBeGreaterThan(100);
    for (const source of files) expect(source).not.toMatch(/serviceWorker\.register/);
  });
});

describe("AC-109 · safe areas", () => {
  it("AC-109 c8 · globals.css defines the safe-area utilities the frame, composer, sheets and toasts use", () => {
    for (const name of ["pt-safe", "pb-safe", "pl-safe", "pr-safe"]) {
      expect(globals, name).toMatch(new RegExp(`@utility ${name} \\{[^}]*env\\(safe-area-inset-`));
    }
  });
});
