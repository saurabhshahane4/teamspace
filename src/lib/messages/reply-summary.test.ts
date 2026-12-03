import { describe, expect, it } from "vitest";
import { lastReplyText, recentRepliers, replyCountText } from "./reply-summary";

// AC-95 · the summary under a message with replies: up to 3 recent repliers, the count and
// "Last reply" with a relative time.

const NOW = new Date("2026-12-03T15:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

describe("AC-95 · relative time of the last reply", () => {
  it("AC-95 c1 · just now, then minutes, then hours on the same day", () => {
    expect(lastReplyText(ago(0), NOW, "UTC")).toBe("just now");
    expect(lastReplyText(ago(59_000), NOW, "UTC")).toBe("just now");
    expect(lastReplyText(ago(MIN), NOW, "UTC")).toBe("1 minute ago");
    expect(lastReplyText(ago(5 * MIN), NOW, "UTC")).toBe("5 minutes ago");
    expect(lastReplyText(ago(59 * MIN), NOW, "UTC")).toBe("59 minutes ago");
    expect(lastReplyText(ago(HOUR), NOW, "UTC")).toBe("1 hour ago");
    expect(lastReplyText(ago(2 * HOUR), NOW, "UTC")).toBe("2 hours ago");
    expect(lastReplyText(ago(15 * HOUR), NOW, "UTC")).toBe("15 hours ago");
  });

  it('AC-95 c2 · the reader\'s previous calendar day is "yesterday", in their time zone', () => {
    // 16 hours before 15:00 UTC is 23:00 the day before in UTC …
    expect(lastReplyText(ago(16 * HOUR), NOW, "UTC")).toBe("yesterday");
    // … but still today in Kolkata (UTC+5:30: 04:30 on 3 December).
    expect(lastReplyText(ago(16 * HOUR), NOW, "Asia/Kolkata")).toBe("16 hours ago");
    expect(lastReplyText("2026-12-02T00:10:00Z", NOW, "UTC")).toBe("yesterday");
  });

  it("AC-95 c3 · older than yesterday is a date, with the year only when it isn't this year", () => {
    expect(lastReplyText("2026-12-01T10:00:00Z", NOW, "UTC")).toBe("1 Dec");
    expect(lastReplyText("2025-11-28T10:00:00Z", NOW, "UTC")).toBe("28 Nov 2025");
  });

  it("AC-95 c4 · a time a little in the future (clock skew) reads as just now", () => {
    expect(lastReplyText(new Date(NOW.getTime() + 30_000).toISOString(), NOW, "UTC")).toBe(
      "just now",
    );
  });
});

describe("AC-95 · repliers and count", () => {
  const reply = (author: string, seq: number) => ({
    author: { id: author, displayName: author.toUpperCase(), avatarColor: seq },
    seq,
  });

  it("AC-95 c5 · up to 3 different people, the most recent reply first", () => {
    const replies = [reply("a", 1), reply("b", 2), reply("a", 3), reply("c", 4), reply("d", 5)];
    expect(recentRepliers(replies).map((r) => r.id)).toEqual(["d", "c", "a"]);
    expect(recentRepliers([reply("a", 1), reply("a", 2)]).map((r) => r.id)).toEqual(["a"]);
    expect(recentRepliers([])).toEqual([]);
  });

  it('AC-95 c6 · "1 reply", "3 replies"', () => {
    expect(replyCountText(1)).toBe("1 reply");
    expect(replyCountText(3)).toBe("3 replies");
    expect(replyCountText(1200)).toBe("1,200 replies");
  });
});
