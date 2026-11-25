/**
 * Design tokens to CSS (ADR-0011, docs/handoff.md §1.2).
 *
 * design/tokens.json holds one list per family; every token has a name, a value and a usage note.
 * This module validates the file and renders two committed, generated files:
 *
 * - src/styles/tokens.css: one custom property per token on :root (`--<name>`). Colours and
 *   shadows have light values on :root and dark values under [data-theme="dark"]. Type styles
 *   are classes (`.body`, `.caption`, ...).
 * - src/styles/theme.css: a Tailwind v4 `@theme` that maps utilities to those properties,
 *   e.g. `bg-accent` -> `var(--accent)`, `p-200` -> `var(--space-200)`, `w-sidebar` -> `var(--size-sidebar)`.
 */

export const TOKENS_JSON = "design/tokens.json";
export const TOKENS_CSS = "src/styles/tokens.css";
export const THEME_CSS = "src/styles/theme.css";

export interface Themed {
  light: string;
  dark: string;
}

export interface TypeStyle {
  font: string;
  size: string;
  lineHeight: string;
  weight: string;
}

export interface Token<V> {
  name: string;
  value: V;
  usage: string;
}

export interface Tokens {
  color: Token<Themed>[];
  font: Token<string>[];
  type: Token<TypeStyle>[];
  space: Token<string>[];
  radius: Token<string>[];
  size: Token<string>[];
  shadow: Token<Themed>[];
  motion: Token<string>[];
  breakpoint: Token<string>[];
}

export const FAMILIES = [
  "color",
  "font",
  "type",
  "space",
  "radius",
  "size",
  "shadow",
  "motion",
  "breakpoint",
] as const satisfies readonly (keyof Tokens)[];

export class TokenError extends Error {
  override name = "TokenError";
}

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
// Values are written into CSS as they are. Refuse anything that could end a declaration or block.
const UNSAFE = /[;{}<>\\\r\n]/;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(path: string, message: string): never {
  throw new TokenError(`${TOKENS_JSON}${path ? ` ${path}` : ""}: ${message}`);
}

function cssValue(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") fail(path, "expected a non-empty string");
  if (UNSAFE.test(value))
    fail(path, `character not allowed in a CSS value: ${JSON.stringify(value)}`);
  return value.trim();
}

/** A number is a length in px; a string is used as it is ("1.5rem"). */
function length(value: unknown, path: string): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) fail(path, "expected a non-negative number of px");
    return `${value}px`;
  }
  return cssValue(value, path);
}

function fontWeight(value: unknown, path: string): string {
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 1 || value > 1000) fail(path, "expected 1-1000");
    return String(value);
  }
  return cssValue(value, path);
}

function themed(value: unknown, path: string): Themed {
  if (!isObject(value)) fail(path, 'expected { "light": ..., "dark": ... }');
  return {
    light: cssValue(value.light, `${path}.light`),
    dark: cssValue(value.dark, `${path}.dark`),
  };
}

/** Validates the parsed JSON of design/tokens.json. Throws TokenError naming the bad entry. */
export function parseTokens(raw: unknown): Tokens {
  if (!isObject(raw)) fail("", "expected an object with one list per token family");
  const file: Json = raw;
  for (const key of Object.keys(file)) {
    if (!key.startsWith("$") && !(FAMILIES as readonly string[]).includes(key)) {
      fail(
        key,
        `unknown token family. Known families: ${FAMILIES.join(", ")}. ` +
          "Teach scripts/lib/tokens.ts how to emit it before adding it.",
      );
    }
  }

  const seen = new Set<string>();
  function list<V>(family: keyof Tokens, parseValue: (value: unknown, path: string) => V) {
    const items = file[family] ?? [];
    if (!Array.isArray(items)) fail(family, "expected a list of tokens");
    return items.map((item: unknown, i): Token<V> => {
      const path = `${family}[${i}]`;
      if (!isObject(item)) fail(path, "expected { name, value, usage }");
      const { name, usage } = item;
      if (typeof name !== "string" || !NAME.test(name)) {
        fail(`${path}.name`, "expected a lowercase kebab-case name");
      }
      if (seen.has(name))
        fail(`${path}.name`, `duplicate token "${name}" (every token becomes --${name})`);
      seen.add(name);
      if (typeof usage !== "string") fail(`${path}.usage`, "expected a usage note");
      return { name, value: parseValue(item.value, `${path}.value`), usage };
    });
  }

  const font = list("font", cssValue);
  const fontNames = font.map((f) => f.name);

  return {
    color: list("color", themed),
    font,
    type: list("type", (value, path) => {
      if (!isObject(value)) fail(path, "expected { font, size, lineHeight, weight }");
      if (typeof value.font !== "string" || !fontNames.includes(value.font)) {
        fail(
          `${path}.font`,
          `expected the name of a font token (${fontNames.join(", ") || "none defined"})`,
        );
      }
      return {
        font: value.font,
        size: length(value.size, `${path}.size`),
        lineHeight: length(value.lineHeight, `${path}.lineHeight`),
        weight: fontWeight(value.weight, `${path}.weight`),
      };
    }),
    space: list("space", length),
    radius: list("radius", length),
    size: list("size", length),
    shadow: list("shadow", themed),
    motion: list("motion", cssValue),
    breakpoint: list("breakpoint", length),
  };
}

const HEADER =
  "/* Generated by scripts/tokens.ts from design/tokens.json. Do not edit: change the JSON and run `pnpm tokens`. */";

function block(selector: string, first: string[], sections: [string, string[]][]): string[] {
  const lines = [`${selector} {`, ...first.map((l) => `  ${l}`)];
  for (const [title, decls] of sections) {
    if (decls.length === 0) continue;
    if (lines.length > 1) lines.push("");
    lines.push(`  /* ${title} */`, ...decls.map((d) => `  ${d}`));
  }
  lines.push("}");
  return lines;
}

const prop = (name: string, value: string) => `--${name}: ${value};`;

/** src/styles/tokens.css */
export function renderTokensCss(t: Tokens): string {
  const root = block(
    ":root",
    ["color-scheme: light;"],
    [
      ["color", t.color.map((c) => prop(c.name, c.value.light))],
      ["shadow", t.shadow.map((s) => prop(s.name, s.value.light))],
      ["font", t.font.map((f) => prop(f.name, f.value))],
      ["space", t.space.map((s) => prop(s.name, s.value))],
      ["radius", t.radius.map((r) => prop(r.name, r.value))],
      ["size", t.size.map((s) => prop(s.name, s.value))],
      ["motion", t.motion.map((m) => prop(m.name, m.value))],
      ["breakpoint", t.breakpoint.map((b) => prop(b.name, b.value))],
    ],
  );
  const dark = block(
    '[data-theme="dark"]',
    ["color-scheme: dark;"],
    [
      ["color", t.color.map((c) => prop(c.name, c.value.dark))],
      ["shadow", t.shadow.map((s) => prop(s.name, s.value.dark))],
    ],
  );

  const lines = [HEADER, "", ...root, "", ...dark];
  if (t.type.length > 0) {
    lines.push(
      "",
      "/* Type styles. In the components layer so that utilities can still override them. */",
    );
    lines.push("@layer components {");
    t.type.forEach((s, i) => {
      if (i > 0) lines.push("");
      lines.push(
        `  .${s.name} {`,
        `    font-family: var(--${s.value.font});`,
        `    font-size: ${s.value.size};`,
        `    line-height: ${s.value.lineHeight};`,
        `    font-weight: ${s.value.weight};`,
        "  }",
      );
    });
    lines.push("}");
  }
  return `${lines.join("\n")}\n`;
}

/** "space-200" in family "space" -> "200"; names without the prefix are kept whole. */
function suffix(name: string, prefix: string): string {
  return name.startsWith(`${prefix}-`) ? name.slice(prefix.length + 1) : name;
}

/** src/styles/theme.css */
export function renderThemeCss(t: Tokens): string {
  const keys = new Map<string, string>();
  const map = (themeVar: string, value: string, from: string) => {
    const earlier = keys.get(themeVar);
    if (earlier)
      throw new TokenError(
        `${TOKENS_JSON}: tokens "${earlier}" and "${from}" both map to --${themeVar}`,
      );
    keys.set(themeVar, from);
    return prop(themeVar, value);
  };
  const toVar = (themeVar: string, name: string) => map(themeVar, `var(--${name})`, name);
  // Drop Tailwind's defaults for a namespace only when the tokens replace them.
  const reset = (tokens: unknown[], namespace: string) =>
    tokens.length > 0 ? [`--${namespace}-*: initial;`] : [];

  const theme = block(
    "@theme inline reference",
    [],
    [
      [
        "Colour: semantic tokens only (bg-surface, text-ink, bg-accent). The default palette is removed.",
        [...reset(t.color, "color"), ...t.color.map((c) => toVar(`color-${c.name}`, c.name))],
      ],
      [
        "Spacing: p-200, gap-400, ...",
        t.space.map((s) => toVar(`spacing-${suffix(s.name, "space")}`, s.name)),
      ],
      [
        "Sizes: w-sidebar, h-header, size-avatar, ...",
        t.size.map((s) => toVar(`spacing-${suffix(s.name, "size")}`, s.name)),
      ],
      [
        "Radius: rounded-md, rounded-pill, ...",
        t.radius.map((r) => toVar(`radius-${suffix(r.name, "radius")}`, r.name)),
      ],
      [
        "Shadow: shadow-menu, ...",
        t.shadow.map((s) => toVar(`shadow-${suffix(s.name, "shadow")}`, s.name)),
      ],
      [
        "Font: font-sans, font-mono",
        t.font.map((f) => toVar(`font-${suffix(f.name, "font")}`, f.name)),
      ],
      [
        "Easing: ease-standard. Durations have no Tailwind namespace: use duration-(--duration-fast).",
        t.motion.filter((m) => m.name.startsWith("ease-")).map((m) => toVar(m.name, m.name)),
      ],
      [
        "Breakpoints (ADR-0012): tablet:, desktop:. Media queries can't read custom properties, so these are values.",
        [
          ...reset(t.breakpoint, "breakpoint"),
          ...t.breakpoint.map((b) => map(`breakpoint-${suffix(b.name, "bp")}`, b.value, b.name)),
        ],
      ],
    ],
  );

  const lines = [
    HEADER,
    "",
    "/* The theme is chosen with data-theme on <html> (ADR-0011), so dark: follows it too. */",
    '@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));',
    "",
    ...theme,
  ];
  return `${lines.join("\n")}\n`;
}

/** Generated files keyed by their path from the repo root. */
export function generate(raw: unknown): Record<string, string> {
  const tokens = parseTokens(raw);
  return { [TOKENS_CSS]: renderTokensCss(tokens), [THEME_CSS]: renderThemeCss(tokens) };
}
