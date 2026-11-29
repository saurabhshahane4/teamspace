import { describe, expect, it } from "vitest";
import { parseQuery } from "./query";
import { snippet } from "./snippet";

const text = (parts: { text: string }[]) => parts.map((part) => part.text).join("");
const marked = (parts: { text: string; match: boolean }[]) =>
  parts.filter((part) => part.match).map((part) => part.text);

describe("snippet", () => {
  it("AC-48 c8 · marks whole words, whatever their case", () => {
    const { parts } = snippet("Deploy the Plan today", parseQuery("deploy plan "));
    expect(text(parts)).toBe("Deploy the Plan today");
    expect(marked(parts)).toEqual(["Deploy", "Plan"]);
  });

  it("AC-48 c8 · marks words that start with the word being typed", () => {
    const { parts } = snippet("deployment and deployed, not undeploy", parseQuery("deplo"));
    expect(marked(parts)).toEqual(["deployment", "deployed"]);
  });

  it("AC-48 c8 · marks each word of a phrase", () => {
    const { parts } = snippet("the launch plan is final", parseQuery('"launch plan"'));
    expect(marked(parts)).toEqual(["launch", "plan"]);
  });

  it("AC-48 c8 · a whole word doesn't match inside a longer word", () => {
    const { parts } = snippet("planning a plan", parseQuery("plan "));
    expect(marked(parts)).toEqual(["plan"]);
  });

  it("AC-48 c8 · a long text is cut around the first match, on word boundaries, with ellipsis flags", () => {
    const body = `${"filler ".repeat(60)}needle ${"filler ".repeat(60)}`;
    const { parts, before, after } = snippet(body, parseQuery("needle "), 120);
    const shown = text(parts);
    expect(shown.length).toBeLessThanOrEqual(120);
    expect(shown).toContain("needle");
    expect(before).toBe(true);
    expect(after).toBe(true);
    expect(shown.startsWith("filler")).toBe(true); // a whole word, never "iller"
    expect(marked(parts)).toEqual(["needle"]);
  });

  it("AC-48 c8 · a short text is shown whole, no ellipsis", () => {
    const { parts, before, after } = snippet("one needle here", parseQuery("needle "));
    expect(text(parts)).toBe("one needle here");
    expect([before, after]).toEqual([false, false]);
  });

  it("AC-48 c8 · with no match in the text it shows the start", () => {
    const { parts, before, after } = snippet("x ".repeat(200), parseQuery("zzz "), 50);
    expect(text(parts).length).toBeLessThanOrEqual(50);
    expect(marked(parts)).toEqual([]);
    expect([before, after]).toEqual([false, true]);
  });

  it("AC-48 c8 · markup stays text: nothing is parsed, the parts are plain strings", () => {
    const { parts } = snippet(
      "<b>needle</b> & <img src=x onerror=alert(1)>",
      parseQuery("needle "),
    );
    expect(text(parts)).toBe("<b>needle</b> & <img src=x onerror=alert(1)>");
    expect(marked(parts)).toEqual(["needle"]);
    expect(parts.every((part) => typeof part.text === "string")).toBe(true);
  });

  it("AC-48 c8 · line breaks are folded into spaces for a one-line snippet", () => {
    const { parts } = snippet("line one\nneedle\n\nline two", parseQuery("needle "));
    expect(text(parts)).toBe("line one needle line two");
  });
});
