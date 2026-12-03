import { describe, expect, it } from "vitest";
import { keyboardOpen } from "./pointer";

const field = (tagName: string, type = "", isContentEditable = false) => ({
  tagName,
  type,
  isContentEditable,
});

describe("AC-112 · the tab bar hides while the on-screen keyboard is open", () => {
  it("AC-112 c3 · a focused text field on a touch screen opens the keyboard", () => {
    expect(keyboardOpen(true, field("TEXTAREA"))).toBe(true);
    expect(keyboardOpen(true, field("INPUT", "text"))).toBe(true);
    expect(keyboardOpen(true, field("INPUT", "search"))).toBe(true);
    expect(keyboardOpen(true, field("INPUT", "email"))).toBe(true);
    expect(keyboardOpen(true, field("DIV", "", true))).toBe(true);
  });

  it("AC-112 c4 · no keyboard for buttons, checkboxes, nothing focused, or a mouse and keyboard", () => {
    expect(keyboardOpen(true, field("BUTTON"))).toBe(false);
    expect(keyboardOpen(true, field("INPUT", "checkbox"))).toBe(false);
    expect(keyboardOpen(true, field("INPUT", "radio"))).toBe(false);
    expect(keyboardOpen(true, null)).toBe(false);
    expect(keyboardOpen(false, field("TEXTAREA"))).toBe(false);
  });
});
