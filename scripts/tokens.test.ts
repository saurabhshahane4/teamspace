import { describe, expect, it } from "vitest";
import { THEME_CSS, TOKENS_CSS, TokenError, generate, parseTokens } from "./lib/tokens";

const tokens = () => ({
  $note: "keys starting with $ are ignored",
  color: [
    { name: "accent", value: { light: "#0e7468", dark: "#4fc7b6" }, usage: "Primary action fill." },
  ],
  font: [{ name: "font-sans", value: '"IBM Plex Sans", sans-serif', usage: "UI text." }],
  type: [
    {
      name: "body",
      value: { font: "font-sans", size: 15, lineHeight: 22, weight: 400 },
      usage: "Message text.",
    },
  ],
  space: [{ name: "space-200", value: 8, usage: "Gap." }],
  radius: [{ name: "radius-pill", value: 9999, usage: "Pills." }],
  size: [{ name: "size-sidebar", value: 272, usage: "Sidebar width." }],
  shadow: [
    {
      name: "shadow-menu",
      value: { light: "0 4px 16px rgb(0 0 0 / 0.1)", dark: "0 4px 16px rgb(0 0 0 / 0.5)" },
      usage: "Menus.",
    },
  ],
  motion: [
    { name: "duration-fast", value: "120ms", usage: "Hover." },
    { name: "ease-standard", value: "cubic-bezier(0.2, 0, 0, 1)", usage: "Easing." },
  ],
  breakpoint: [{ name: "bp-tablet", value: 768, usage: "Tablet layout." }],
});

const block = (css: string, selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("\n}", start));
};

describe("tokens · tokens.css", () => {
  const css = generate(tokens())[TOKENS_CSS];

  it("puts light colours and shadows on :root and dark ones under [data-theme=dark]", () => {
    expect(block(css, ":root")).toContain("--accent: #0e7468;");
    expect(block(css, ":root")).toContain("--shadow-menu: 0 4px 16px rgb(0 0 0 / 0.1);");
    expect(block(css, '[data-theme="dark"]')).toContain("--accent: #4fc7b6;");
    expect(block(css, '[data-theme="dark"]')).toContain(
      "--shadow-menu: 0 4px 16px rgb(0 0 0 / 0.5);",
    );
  });

  it("emits single-value tokens on :root, numbers as px", () => {
    const root = block(css, ":root");
    for (const decl of [
      "--space-200: 8px;",
      "--radius-pill: 9999px;",
      "--size-sidebar: 272px;",
      "--duration-fast: 120ms;",
      '--font-sans: "IBM Plex Sans", sans-serif;',
    ]) {
      expect(root).toContain(decl);
    }
  });

  it("emits type styles as classes that use the font token", () => {
    expect(css).toContain(
      [
        "  .body {",
        "    font-family: var(--font-sans);",
        "    font-size: 15px;",
        "    line-height: 22px;",
        "    font-weight: 400;",
        "  }",
      ].join("\n"),
    );
  });
});

describe("tokens · theme.css", () => {
  const css = generate(tokens())[THEME_CSS];

  it("maps Tailwind utilities to the token variables", () => {
    for (const decl of [
      "--color-accent: var(--accent);",
      "--spacing-200: var(--space-200);",
      "--spacing-sidebar: var(--size-sidebar);",
      "--radius-pill: var(--radius-pill);",
      "--shadow-menu: var(--shadow-menu);",
      "--font-sans: var(--font-sans);",
      "--ease-standard: var(--ease-standard);",
    ]) {
      expect(css).toContain(decl);
    }
  });

  it("removes the default palette and breakpoints, and writes breakpoints as values", () => {
    expect(css).toContain("--color-*: initial;");
    expect(css).toContain("--breakpoint-*: initial;");
    expect(css).toContain("--breakpoint-tablet: 768px;");
  });

  it("makes dark: follow data-theme", () => {
    expect(css).toContain(
      '@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));',
    );
  });
});

describe("tokens · validation", () => {
  const rejects = (edit: (t: ReturnType<typeof tokens>) => unknown, message: RegExp) => {
    const t = tokens();
    const raw = edit(t) ?? t;
    expect(() => parseTokens(raw)).toThrow(TokenError);
    expect(() => parseTokens(raw)).toThrow(message);
  };

  it("rejects a colour without a dark value", () => {
    rejects((t) => void (t.color[0].value = { light: "#fff" } as never), /color\[0\]\.value\.dark/);
  });

  it("rejects a name used twice, even across families", () => {
    rejects((t) => void (t.space[0].name = "accent"), /duplicate token "accent"/);
  });

  it("rejects an unknown family", () => {
    rejects((t) => ({ ...t, zIndex: [] }), /zIndex: unknown token family/);
  });

  it("rejects a value that could break out of its CSS declaration", () => {
    rejects(
      (t) => void (t.motion[0].value = "1s; } body { display: none"),
      /not allowed in a CSS value/,
    );
  });

  it("rejects a type style whose font is not a font token", () => {
    rejects((t) => void (t.type[0].value.font = "font-serif"), /type\[0\]\.value\.font/);
  });

  it("rejects a token without a usage note", () => {
    rejects((t) => void delete (t.radius[0] as { usage?: string }).usage, /radius\[0\]\.usage/);
  });
});
