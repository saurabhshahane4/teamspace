import { describe, expect, it } from "vitest";
import { compareToViewer, formatLocalTime, offsetMinutes } from "./time";

// AC-59 · another person's local time on their profile (docs/plans/slice-13.md Q-S13-8). Instants
// are fixed in UTC, so the tests hold in any time zone the machine runs in.
const NOW = new Date("2026-11-29T16:00:00Z"); // 16:00 UTC

describe("offsetMinutes", () => {
  it("AC-59 c1 · is the zone's offset from UTC at that instant, half hours included", () => {
    expect(offsetMinutes("UTC", NOW)).toBe(0);
    expect(offsetMinutes("Asia/Kolkata", NOW)).toBe(330);
    expect(offsetMinutes("Asia/Kathmandu", NOW)).toBe(345);
    expect(offsetMinutes("America/New_York", NOW)).toBe(-300); // EST in late November
  });

  it("AC-59 c1 · follows daylight saving: the same zone differs between seasons", () => {
    expect(offsetMinutes("Europe/Berlin", new Date("2026-07-01T12:00:00Z"))).toBe(120);
    expect(offsetMinutes("Europe/Berlin", new Date("2026-12-01T12:00:00Z"))).toBe(60);
  });

  it("AC-59 c2 · is null for a name the browser doesn't know", () => {
    expect(offsetMinutes("Mars/Olympus", NOW)).toBeNull();
    expect(offsetMinutes("", NOW)).toBeNull();
  });
});

describe("formatLocalTime", () => {
  it("AC-59 c1 · writes the time in the person's zone", () => {
    expect(formatLocalTime(NOW, "Asia/Kolkata", "en-US")).toBe("9:30 PM");
    expect(formatLocalTime(NOW, "America/New_York", "en-US")).toBe("11:00 AM");
    expect(formatLocalTime(NOW, "UTC", "en-GB")).toBe("16:00");
  });

  it("AC-59 c2 · is null for an unknown zone, so the card says it isn't set", () => {
    expect(formatLocalTime(NOW, "Mars/Olympus", "en-US")).toBeNull();
  });
});

describe("compareToViewer", () => {
  it("AC-59 c3 · says how far ahead of or behind the viewer someone is", () => {
    expect(compareToViewer(NOW, "Asia/Kolkata", "UTC")).toBe("5 h 30 min ahead of you");
    expect(compareToViewer(NOW, "America/New_York", "UTC")).toBe("5 h behind you");
    expect(compareToViewer(NOW, "Asia/Kolkata", "Asia/Kolkata")).toBe("same time as you");
    expect(compareToViewer(NOW, "Asia/Kolkata", "Asia/Calcutta")).toBe("same time as you");
    expect(compareToViewer(NOW, "Asia/Kathmandu", "Asia/Kolkata")).toBe("15 min ahead of you");
  });

  it("AC-59 c3 · says nothing when either zone is unusable", () => {
    expect(compareToViewer(NOW, "Mars/Olympus", "UTC")).toBeNull();
    expect(compareToViewer(NOW, "UTC", "Mars/Olympus")).toBeNull();
  });
});
