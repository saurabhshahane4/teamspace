import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODE_TOKEN_KINDS } from "./tokens";

// AC-102 · the highlighting colours are semantic tokens (design/tokens.json) that meet WCAG AA
// (4.5:1) on the code block's background in both themes. The block is `bg-ink-muted/15` over
// `surface`, so the background is that blend.

interface ColorToken {
  name: string;
  value: { light: string; dark: string };
}

const tokens = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, "../../../design/tokens.json"), "utf8"),
) as { color: ColorToken[] };
const color = (name: string) => {
  const found = tokens.color.find((token) => token.name === name);
  if (!found) throw new Error(`no colour token ${name}`);
  return found.value;
};

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const channel = (c: number) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: number[]) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const blend = (top: number[], bottom: number[], alpha: number) =>
  top.map((value, i) => value * alpha + bottom[i] * (1 - alpha));

describe("AC-102 · code colour tokens", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`AC-102 c1 · every code token meets 4.5:1 on the code background (${theme})`, () => {
      const background = blend(rgb(color("ink-muted")[theme]), rgb(color("surface")[theme]), 0.15);
      const failing = CODE_TOKEN_KINDS.map((kind) => {
        const ratio = contrast(rgb(color(`code-${kind}`)[theme]), background);
        return { kind, ratio: Math.round(ratio * 100) / 100 };
      }).filter(({ ratio }) => ratio < 4.5);
      expect(failing).toEqual([]);
    });
  }
});
