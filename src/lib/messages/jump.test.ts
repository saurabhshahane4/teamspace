import { describe, expect, it } from "vitest";
import {
  arrivedSince,
  jumpLabel,
  showJump,
  showUnreadBar,
  unreadBarCount,
  unreadBarText,
} from "./jump";

// AC-97 · "Jump to recent" / "↓ N new messages" at the bottom, and "N new messages since 10:42" at
// the top, as pure functions of the scroll position and the rows.

const row = (seq: number, author = "other", extra: object = {}) => ({
  id: `m${seq}`,
  seq,
  author: { id: author },
  kind: "user" as const,
  parentId: null,
  status: undefined as "sending" | "failed" | undefined,
  ...extra,
});

describe("AC-97 · jump to recent", () => {
  it("AC-97 c1 · shows once the reader is more than one screen above the newest message", () => {
    expect(showJump({ fromBottom: 0, viewport: 600, hasNewer: false })).toBe(false);
    expect(showJump({ fromBottom: 600, viewport: 600, hasNewer: false })).toBe(false);
    expect(showJump({ fromBottom: 601, viewport: 600, hasNewer: false })).toBe(true);
  });

  it("AC-97 c2 · also shows while newer pages aren't loaded yet (opened at the first unread)", () => {
    expect(showJump({ fromBottom: 10, viewport: 600, hasNewer: true })).toBe(true);
  });

  it('AC-97 c3 · "Jump to recent", or "N new messages" when others posted meanwhile', () => {
    expect(jumpLabel(0)).toBe("Jump to recent");
    expect(jumpLabel(1)).toBe("1 new message");
    expect(jumpLabel(12)).toBe("12 new messages");
  });

  it("AC-97 c4 · counts settled messages from other people after the moment it appeared", () => {
    const rows = [
      row(1),
      row(2),
      row(3, "me"),
      row(4),
      row(5, "other", { status: "sending" }),
      row(6, "other", { kind: "system" }),
    ];
    expect(arrivedSince(rows, 2, "me")).toBe(1);
    expect(arrivedSince(rows, 0, "me")).toBe(3);
    expect(arrivedSince(rows, null, "me")).toBe(0);
  });
});

describe('AC-97 · "N new messages since 10:42"', () => {
  it("AC-97 c5 · shows while the visit's first unread is above the visible area, until dismissed", () => {
    const base = { hasFirstUnread: true, lineAbove: true, dismissed: false };
    expect(showUnreadBar(base)).toBe(true);
    expect(showUnreadBar({ ...base, lineAbove: false })).toBe(false);
    expect(showUnreadBar({ ...base, dismissed: true })).toBe(false);
    expect(showUnreadBar({ ...base, hasFirstUnread: false })).toBe(false);
  });

  it("AC-97 c6 · counts other people's messages from the first unread on; + when more are to load", () => {
    const rows = [row(1), row(2), row(3, "me"), row(4), row(5, "other", { kind: "system" })];
    expect(unreadBarCount(rows, "m2", "me", false)).toBe("2");
    expect(unreadBarCount(rows, "m2", "me", true)).toBe("2+");
    expect(unreadBarCount(rows, "missing", "me", false)).toBe("0");
  });

  it("AC-97 c7 · the words", () => {
    expect(unreadBarText("1", "10:42")).toBe("1 new message since 10:42");
    expect(unreadBarText("25+", "09:05")).toBe("25+ new messages since 09:05");
  });
});
