import { describe, expect, it } from "vitest";
import { decideNotification, kindEnabled, type NotifyInput } from "./decide";

// AC-67 · which kinds of browser notification a person wants (Q-S14-4, Q-S14-5). The filter sits
// in the same fixed order as the other reasons, so the reason is always the first that applies.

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

describe("kindEnabled", () => {
  it("AC-67 c2 · reads the person's three switches", () => {
    const prefs = { notifyDms: true, notifyMentions: false, notifyReplies: true };
    expect(kindEnabled(prefs, "dm")).toBe(true);
    expect(kindEnabled(prefs, "mention")).toBe(false);
    expect(kindEnabled(prefs, "reply")).toBe(true);
  });

  it("AC-67 c2 · all kinds are on when the preferences aren't known yet", () => {
    for (const kind of ["dm", "mention", "reply"] as const)
      expect(kindEnabled(null, kind)).toBe(true);
  });
});

describe("decideNotification with kinds", () => {
  it("AC-67 c2 · a kind the person turned off doesn't show, with the reason 'type'", () => {
    expect(decideNotification({ ...base, kind: "dm", typeEnabled: false })).toEqual({
      show: false,
      reason: "type",
    });
    expect(decideNotification({ ...base, kind: "mention", typeEnabled: false })).toEqual({
      show: false,
      reason: "type",
    });
    expect(decideNotification({ ...base, kind: "reply", typeEnabled: false })).toEqual({
      show: false,
      reason: "type",
    });
  });

  it("AC-67 c2 · a kind left on shows as before, and so does one whose switch isn't passed", () => {
    expect(decideNotification({ ...base, kind: "reply", typeEnabled: true })).toEqual({
      show: true,
    });
    expect(decideNotification(base)).toEqual({ show: true });
  });

  it("AC-67 c2 · turning a kind off doesn't override the earlier reasons", () => {
    expect(decideNotification({ ...base, optedIn: false, typeEnabled: false })).toEqual({
      show: false,
      reason: "off",
    });
    expect(decideNotification({ ...base, permission: "denied", typeEnabled: false })).toEqual({
      show: false,
      reason: "permission",
    });
    expect(decideNotification({ ...base, authorId: "me", typeEnabled: false })).toEqual({
      show: false,
      reason: "own",
    });
  });

  it("AC-67 c2 · a thread reply in a muted conversation is silenced like a direct message; a mention isn't (AC-53)", () => {
    expect(decideNotification({ ...base, kind: "reply", muted: true })).toEqual({
      show: false,
      reason: "muted",
    });
    expect(decideNotification({ ...base, kind: "mention", muted: true })).toEqual({ show: true });
  });

  it("AC-67 c5 · do not disturb, scheduled or manual, stops every kind, mentions too (AC-54)", () => {
    for (const kind of ["dm", "mention", "reply"] as const)
      expect(decideNotification({ ...base, kind, dndActive: true })).toEqual({
        show: false,
        reason: "dnd",
      });
  });
});

describe("AC-94 · reminders", () => {
  const reminder: NotifyInput = { ...base, kind: "reminder" };
  it("AC-94 c7 · a reminder notifies even about one's own message, in a muted channel, whatever the kind switches", () => {
    expect(decideNotification({ ...reminder, authorId: "me" })).toEqual({ show: true });
    expect(decideNotification({ ...reminder, muted: true })).toEqual({ show: true });
    expect(
      kindEnabled({ notifyDms: false, notifyMentions: false, notifyReplies: false }, "reminder"),
    ).toBe(true);
  });
  it("AC-94 c7 · but not during do-not-disturb, nor with notifications off, nor while a tab is focused", () => {
    expect(decideNotification({ ...reminder, dndActive: true })).toEqual({
      show: false,
      reason: "dnd",
    });
    expect(decideNotification({ ...reminder, optedIn: false })).toEqual({
      show: false,
      reason: "off",
    });
    expect(decideNotification({ ...reminder, anyTabFocused: true })).toEqual({
      show: false,
      reason: "focused",
    });
  });
});
