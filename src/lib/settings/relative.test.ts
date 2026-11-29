import { describe, expect, it } from "vitest";
import { lastActiveText } from "./relative";

// AC-71 · the "Last active" column.

const NOW = Date.parse("2026-11-29T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("lastActiveText", () => {
  it("AC-71 c7 · says Never without a time, or with one that can't be read", () => {
    expect(lastActiveText(null, NOW)).toBe("Never");
    expect(lastActiveText("not a time", NOW)).toBe("Never");
  });

  it("AC-71 c7 · picks the coarsest unit that fits", () => {
    expect(lastActiveText(ago(30_000), NOW)).toBe("Just now");
    expect(lastActiveText(ago(60_000), NOW)).toBe("1 minute ago");
    expect(lastActiveText(ago(5 * 60_000), NOW)).toBe("5 minutes ago");
    expect(lastActiveText(ago(3_600_000), NOW)).toBe("1 hour ago");
    expect(lastActiveText(ago(23 * 3_600_000), NOW)).toBe("23 hours ago");
    expect(lastActiveText(ago(2 * 86_400_000), NOW)).toBe("2 days ago");
    expect(lastActiveText(ago(21 * 86_400_000), NOW)).toBe("3 weeks ago");
    expect(lastActiveText(ago(90 * 86_400_000), NOW)).toBe("3 months ago");
  });

  it("AC-71 c7 · a time in the future (clock skew) is Just now", () => {
    expect(lastActiveText(new Date(NOW + 5_000).toISOString(), NOW)).toBe("Just now");
  });
});
