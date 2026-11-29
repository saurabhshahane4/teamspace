import { describe, expect, it } from "vitest";
import {
  checkStatusClearAt,
  isKnownTimeZone,
  parseStatusChanged,
  StatusBody,
  UpdateProfileBody,
} from "./profile";

// AC-58, AC-59 · the profile and status contracts (docs/api.md §3.7; plan Q-S13-1, Q-S13-2, Q-S13-6).
const ID = "a0000000-0000-4000-8000-000000000002";

describe("isKnownTimeZone", () => {
  it("AC-59 c2 · accepts IANA names and refuses everything else", () => {
    for (const zone of [
      "Asia/Kolkata",
      "Europe/Berlin",
      "America/New_York",
      "UTC",
      "Pacific/Auckland",
    ])
      expect(isKnownTimeZone(zone), zone).toBe(true);
    for (const zone of [
      "Mars/Olympus",
      "not a zone",
      "",
      "+05:30",
      "Asia/Kolkata ",
      "../etc/passwd",
    ])
      expect(isKnownTimeZone(zone), zone).toBe(false);
  });
});

describe("UpdateProfileBody", () => {
  it("AC-59 c1 · takes a title and/or a time zone, trimmed; null clears", () => {
    expect(
      UpdateProfileBody.parse({ title: "  Staff engineer ", timeZone: "Asia/Kolkata" }),
    ).toEqual({
      title: "Staff engineer",
      timeZone: "Asia/Kolkata",
    });
    expect(UpdateProfileBody.parse({ timeZone: null })).toEqual({ timeZone: null });
    expect(UpdateProfileBody.parse({ title: "   " })).toEqual({ title: null });
  });

  it("AC-59 c2 · needs at least one key and nothing else; 80 characters at most; known zones only", () => {
    expect(UpdateProfileBody.safeParse({}).success).toBe(false);
    expect(UpdateProfileBody.safeParse({ email: "x@y.z" }).success).toBe(false);
    expect(UpdateProfileBody.safeParse({ displayName: "x" }).success).toBe(true); // Slice 14, AC-66
    expect(UpdateProfileBody.safeParse({ title: "t".repeat(81) }).success).toBe(false);
    expect(UpdateProfileBody.safeParse({ title: "t".repeat(80) }).success).toBe(true);
    expect(UpdateProfileBody.safeParse({ title: "bad\u0007bell" }).success).toBe(false);
    expect(UpdateProfileBody.safeParse({ timeZone: "Mars/Olympus" }).success).toBe(false);
  });
});

describe("StatusBody and checkStatusClearAt", () => {
  const now = Date.parse("2026-11-29T12:00:00Z");
  const hours = (n: number) => new Date(now + n * 3_600_000).toISOString();

  it("AC-58 c1 · one emoji, up to 100 characters of trimmed text, and an end or null", () => {
    expect(StatusBody.parse({ emoji: "🌴", text: "  On holiday ", clearAt: null })).toEqual({
      emoji: "🌴",
      text: "On holiday",
      clearAt: null,
    });
    expect(StatusBody.parse({ emoji: "👩‍💻", text: "", clearAt: hours(1) }).text).toBe("");
  });

  it("AC-58 c2 · refuses a missing or non-emoji emoji, text over 100, control characters and extra keys", () => {
    const base = { emoji: "🌴", text: "x", clearAt: null };
    expect(StatusBody.safeParse({ ...base, emoji: "" }).success).toBe(false);
    expect(StatusBody.safeParse({ ...base, emoji: "ab" }).success).toBe(false);
    expect(StatusBody.safeParse({ ...base, emoji: "👍👍" }).success).toBe(false);
    expect(StatusBody.safeParse({ ...base, text: "x".repeat(101) }).success).toBe(false);
    expect(StatusBody.safeParse({ ...base, text: "x".repeat(100) }).success).toBe(true);
    expect(StatusBody.safeParse({ ...base, text: "bell\u0007" }).success).toBe(false);
    expect(StatusBody.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(StatusBody.safeParse({ emoji: "🌴", text: "x" }).success).toBe(false);
  });

  it("AC-58 c2 · an end must be in the future and at most 8 days away", () => {
    expect(checkStatusClearAt(null, now)).toBeNull();
    expect(checkStatusClearAt(hours(0.5), now)).toBeNull();
    expect(checkStatusClearAt(hours(191), now)).toBeNull();
    expect(checkStatusClearAt(hours(-1), now)).not.toBeNull();
    expect(checkStatusClearAt(hours(193), now)).not.toBeNull();
    expect(checkStatusClearAt("not a time", now)).not.toBeNull();
  });
});

describe("parseStatusChanged", () => {
  it("AC-58 c6 · keeps the contract's keys; Realtime's own id is dropped; anything else is null", () => {
    expect(
      parseStatusChanged({ type: "status.changed", userId: ID, v: 1, id: "realtime-id" }),
    ).toEqual({ type: "status.changed", userId: ID, v: 1 });
    expect(parseStatusChanged({ type: "status.changed", userId: "nope", v: 1 })).toBeNull();
    expect(parseStatusChanged({ type: "dnd.changed", userId: ID, v: 1 })).toBeNull();
    expect(parseStatusChanged(null)).toBeNull();
  });
});
