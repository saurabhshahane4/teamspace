import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_MOTION_MS, parseCssTime } from "./motion";

// AC-101 · transitions last at most 200 ms, come from the motion tokens, and stop with the
// reduced-motion setting.

const root = path.resolve(import.meta.dirname, "../..");
const globals = readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const tokens = JSON.parse(readFileSync(path.join(root, "design/tokens.json"), "utf8")) as {
  motion: { name: string; value: string }[];
};

describe("AC-101 · motion", () => {
  it("AC-101 c1 · CSS times parse, capped at 200 ms", () => {
    expect(parseCssTime("180ms")).toBe(180);
    expect(parseCssTime("0.12s")).toBe(120);
    expect(parseCssTime("1500ms")).toBe(MAX_MOTION_MS);
    expect(parseCssTime("")).toBe(0);
    expect(parseCssTime("fast")).toBe(0);
  });

  it("AC-101 c2 · the transition tokens are at most 200 ms", () => {
    for (const name of ["duration-fast", "duration-base"]) {
      const token = tokens.motion.find((t) => t.name === name);
      expect(parseCssTime(token?.value ?? "")).toBeGreaterThan(0);
      expect(Number.parseFloat(token!.value)).toBeLessThanOrEqual(200);
    }
  });

  it("AC-101 c3 · every animation and transition in globals.css is inside the no-preference media query and uses the tokens", () => {
    const start = globals.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(start).toBeGreaterThan(-1);
    const outside = globals.slice(0, start);
    expect(outside).not.toMatch(/\b(animation|transition)\s*:/);
    const inside = globals.slice(start);
    for (const rule of inside.matchAll(/\b(animation|transition)\s*:([^;]+);/g)) {
      expect(rule[2], rule[0]).toMatch(/var\(--duration-(fast|base)\)/);
      expect(rule[2], rule[0]).not.toMatch(/\d+m?s\b/);
    }
  });
});
