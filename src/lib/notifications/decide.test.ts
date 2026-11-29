import { describe, expect, it } from "vitest";
import { decideNotification, isDndActive, type NotifyInput } from "./decide";

// AC-52, AC-53, AC-54 · whether a tab shows a browser notification (ADR-0019). Pure: every input
// is a fact the tab already has.
const base: NotifyInput = {
  optedIn: true,
  permission: "granted",
  anyTabFocused: false,
  dndActive: false,
  viewerId: "me",
  authorId: "them",
  kind: "dm",
  muted: false,
};
const decide = (change: Partial<NotifyInput> = {}) => decideNotification({ ...base, ...change });

describe("decideNotification", () => {
  it("AC-52 c1 · shows a direct message while no teamspace tab has focus", () => {
    expect(decide()).toEqual({ show: true });
  });

  it("AC-52 c1 · shows a mention while no teamspace tab has focus", () => {
    expect(decide({ kind: "mention" })).toEqual({ show: true });
  });

  it("AC-52 c2 · shows nothing before the person opted in, even with the permission", () => {
    expect(decide({ optedIn: false })).toEqual({ show: false, reason: "off" });
  });

  it.each(["default", "denied", "unsupported"] as const)(
    "AC-52 c2 · shows nothing when the permission is %s",
    (permission) => {
      expect(decide({ permission })).toEqual({ show: false, reason: "permission" });
    },
  );

  it("AC-52 c3 · shows nothing while a tab of this browser has focus", () => {
    expect(decide({ anyTabFocused: true })).toEqual({ show: false, reason: "focused" });
  });

  it("AC-52 c4 · never shows the person's own message", () => {
    expect(decide({ authorId: "me" })).toEqual({ show: false, reason: "own" });
    expect(decide({ authorId: "me", kind: "mention" })).toEqual({ show: false, reason: "own" });
  });

  it("AC-53 c1 · skips a muted channel or conversation's message", () => {
    expect(decide({ muted: true })).toEqual({ show: false, reason: "muted" });
  });

  it("AC-53 c2 · a mention in a muted channel still notifies", () => {
    expect(decide({ muted: true, kind: "mention" })).toEqual({ show: true });
  });

  it("AC-54 c1 · shows nothing in do-not-disturb, mentions included", () => {
    expect(decide({ dndActive: true })).toEqual({ show: false, reason: "dnd" });
    expect(decide({ dndActive: true, kind: "mention" })).toEqual({ show: false, reason: "dnd" });
  });

  it("AC-52 c5 · reports the first reason in a fixed order (off, permission, own, focused, dnd, muted)", () => {
    expect(
      decide({ optedIn: false, permission: "denied", authorId: "me", anyTabFocused: true }),
    ).toEqual({ show: false, reason: "off" });
    expect(decide({ authorId: "me", anyTabFocused: true, dndActive: true, muted: true })).toEqual({
      show: false,
      reason: "own",
    });
    expect(decide({ anyTabFocused: true, dndActive: true, muted: true })).toEqual({
      show: false,
      reason: "focused",
    });
    expect(decide({ dndActive: true, muted: true })).toEqual({ show: false, reason: "dnd" });
  });
});

describe("isDndActive", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");

  it("AC-54 c2 · no row is off", () => {
    expect(isDndActive(null, now)).toBe(false);
  });

  it("AC-54 c2 · a row without an end is on until turned off", () => {
    expect(isDndActive({ until: null }, now)).toBe(true);
  });

  it("AC-54 c2 · a row ends at its time, and not a moment later", () => {
    expect(isDndActive({ until: "2026-11-29T10:30:00Z" }, now)).toBe(true);
    expect(isDndActive({ until: "2026-11-29T10:00:00Z" }, now)).toBe(false);
    expect(isDndActive({ until: "2026-11-29T09:00:00Z" }, now)).toBe(false);
  });

  it("AC-54 c2 · a time that doesn't parse is off", () => {
    expect(isDndActive({ until: "tomorrow" }, now)).toBe(false);
  });
});
