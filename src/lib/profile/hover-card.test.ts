import { describe, expect, it } from "vitest";
import { canMessage, cardPosition, HOVER_OPEN_MS } from "./hover-card";

// AC-99 · the person hover card: when "Message" shows, and where the card goes.

describe("AC-99 · Message on the hover card follows AC-44", () => {
  const base = {
    own: false,
    deactivated: false,
    viewerRole: "member" as const,
    targetRole: "member" as const,
    sharesChannel: false,
  };

  it("AC-99 c1 · members and admins can message any member or admin", () => {
    expect(canMessage(base)).toBe(true);
    expect(canMessage({ ...base, viewerRole: "admin", targetRole: "admin" })).toBe(true);
  });

  it("AC-99 c2 · a guest on either side needs a shared channel", () => {
    expect(canMessage({ ...base, targetRole: "guest" })).toBe(false);
    expect(canMessage({ ...base, targetRole: "guest", sharesChannel: true })).toBe(true);
    expect(canMessage({ ...base, viewerRole: "guest" })).toBe(false);
    expect(canMessage({ ...base, viewerRole: "guest", sharesChannel: true })).toBe(true);
  });

  it("AC-99 c3 · never for yourself, a deactivated person or someone outside the workspace", () => {
    expect(canMessage({ ...base, own: true })).toBe(false);
    expect(canMessage({ ...base, deactivated: true })).toBe(false);
    expect(canMessage({ ...base, targetRole: null })).toBe(false);
  });
});

describe("AC-99 · placement", () => {
  const viewport = { width: 1280, height: 800 };
  const size = { width: 288, height: 220 };

  it("AC-99 c4 · below the name, left-aligned, kept inside the window", () => {
    expect(cardPosition({ left: 100, top: 100, bottom: 120 }, viewport, size)).toEqual({
      left: 100,
      top: 124,
    });
    // Near the right edge: pulled in, with a 16 px margin.
    expect(cardPosition({ left: 1200, top: 100, bottom: 120 }, viewport, size).left).toBe(976);
    // Narrow screens: never off the left edge.
    expect(
      cardPosition({ left: 10, top: 100, bottom: 120 }, { width: 300, height: 800 }, size).left,
    ).toBe(16);
  });

  it("AC-99 c5 · above the name when there's no room below", () => {
    expect(cardPosition({ left: 100, top: 700, bottom: 720 }, viewport, size)).toEqual({
      left: 100,
      top: 476,
    });
  });

  it("AC-99 c6 · opens after a short delay on hover", () => {
    expect(HOVER_OPEN_MS).toBeGreaterThanOrEqual(300);
    expect(HOVER_OPEN_MS).toBeLessThanOrEqual(800);
  });
});
