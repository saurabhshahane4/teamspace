import { describe, expect, it } from "vitest";
import type { Row } from "./apply";
import { dayKey, dayLabel, GROUP_WINDOW_MS, layoutMessages, readerZone } from "./layout";

// docs/plans/slice-16.md §3.4 · AC-78 grouping and AC-79 date dividers, as pure functions.

let seq = 0;
function msg(at: string, author = "priya", extra: Partial<Row> = {}): Row {
  seq += 1;
  return {
    id: `m${seq}`,
    channelId: "c1",
    parentId: null,
    seq,
    changeSeq: seq,
    body: `message ${seq}`,
    author: { id: author, displayName: author, avatarColor: 1, role: "member" },
    createdAt: at,
    editedAt: null,
    deleted: false,
    replyCount: 0,
    mentions: [],
    attachments: [],
    kind: "user",
    system: null,
    lastReplyAt: null,
    ...extra,
  } as Row;
}

const messagesOnly = (items: ReturnType<typeof layoutMessages>) =>
  items.flatMap((item) => (item.type === "message" ? [item] : []));
const kinds = (items: ReturnType<typeof layoutMessages>) =>
  items.map((item) =>
    item.type === "message" ? (item.grouped ? "+" : "M") : item.type === "day" ? "D" : "N",
  );

const NOW = new Date("2026-12-02T12:00:00Z");
const UTC = { zone: "UTC", now: NOW };

describe("AC-78 · grouping", () => {
  it("AC-78 c1 · the same author within 5 minutes groups; the first keeps the avatar and name", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z"),
      msg("2026-12-02T09:01:00Z"),
      msg("2026-12-02T09:05:59Z"),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "+", "+"]);
  });

  it("AC-78 c1 · exactly 5 minutes after the previous one still groups; a moment more starts a group", () => {
    const first = msg("2026-12-02T09:00:00Z");
    const atFive = msg(new Date(Date.parse(first.createdAt) + GROUP_WINDOW_MS).toISOString());
    const later = msg(new Date(Date.parse(atFive.createdAt) + GROUP_WINDOW_MS + 1).toISOString());
    expect(kinds(layoutMessages([first, atFive, later], UTC))).toEqual(["D", "M", "+", "M"]);
  });

  it("AC-78 c1 · the window is measured from the previous message, not the first of the group", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z"),
      msg("2026-12-02T09:04:00Z"),
      msg("2026-12-02T09:08:00Z"),
      msg("2026-12-02T09:12:00Z"),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "+", "+", "+"]);
  });

  it("AC-78 c2 · another author in between starts a new group", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z", "priya"),
      msg("2026-12-02T09:01:00Z", "arjun"),
      msg("2026-12-02T09:02:00Z", "priya"),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "M", "M"]);
  });

  it("AC-78 c3 · a system line (AC-64) starts a new group and is never grouped itself", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z"),
      msg("2026-12-02T09:01:00Z", "priya", {
        kind: "system",
        system: { event: "topic_changed", topic: "x" },
      } as Partial<Row>),
      msg("2026-12-02T09:02:00Z"),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "M", "M"]);
  });

  it("AC-78 c3 · a failed message is never grouped, and the next one doesn't join it", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z"),
      msg("2026-12-02T09:01:00Z", "priya", { status: "failed" }),
      msg("2026-12-02T09:02:00Z"),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "M", "M"]);
  });

  it("AC-78 c3 · a message still sending groups like a sent one", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z"),
      msg("2026-12-02T09:00:30Z", "priya", { status: "sending" }),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "+"]);
  });

  it("AC-78 c3 · a deleted placeholder (AC-36) is never grouped and ends the group", () => {
    const rows = [
      msg("2026-12-02T09:00:00Z"),
      msg("2026-12-02T09:01:00Z", "priya", { deleted: true, replyCount: 2 }),
      msg("2026-12-02T09:02:00Z"),
    ];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "M", "M"]);
  });

  it("AC-78 c3 · the 'New messages' divider (AC-27) starts a new group", () => {
    const rows = [msg("2026-12-02T09:00:00Z"), msg("2026-12-02T09:01:00Z")];
    const items = layoutMessages(rows, { ...UTC, firstUnreadId: rows[1].id });
    expect(kinds(items)).toEqual(["D", "M", "N", "M"]);
  });

  it("AC-78 c3 · a date divider starts a new group, even within 5 minutes", () => {
    const rows = [msg("2026-12-01T23:58:00Z"), msg("2026-12-02T00:01:00Z")];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "D", "M"]);
  });

  it("AC-78 c3 · a message older than the previous one (clock skew) starts a new group", () => {
    const rows = [msg("2026-12-02T09:05:00Z"), msg("2026-12-02T09:04:00Z")];
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "M"]);
  });

  it("AC-78 c4 · grouping is the same for Comfortable and Compact; only the CSS gaps differ (AC-68)", () => {
    const rows = [msg("2026-12-02T09:00:00Z"), msg("2026-12-02T09:01:00Z")];
    const items = layoutMessages(rows, UTC);
    expect(messagesOnly(items).map((item) => item.groupStart)).toEqual([true, false]);
    // `groupStart` is what globals.css spaces by, for either density.
    expect(messagesOnly(items).map((item) => item.grouped)).toEqual([false, true]);
  });

  it("an empty list lays out as nothing", () => {
    expect(layoutMessages([], UTC)).toEqual([]);
  });
});

describe("AC-79 · date dividers", () => {
  it("AC-79 c1 · one divider before the first message of each day", () => {
    const rows = [
      msg("2026-11-30T10:00:00Z"),
      msg("2026-11-30T11:00:00Z", "arjun"),
      msg("2026-12-02T09:00:00Z"),
    ];
    const days = layoutMessages(rows, UTC).flatMap((item) => (item.type === "day" ? [item] : []));
    expect(days.map((day) => day.key)).toEqual(["2026-11-30", "2026-12-02"]);
    expect(days.map((day) => day.label)).toEqual(["Monday", "Today"]);
  });

  it("AC-79 c2 · the day follows the reader's time zone, not UTC", () => {
    // 23:30 UTC on 1 Dec is already 2 Dec in Kolkata (+05:30) and still 1 Dec in New York.
    const at = "2026-12-01T23:30:00Z";
    expect(dayKey(at, "Asia/Kolkata")).toBe("2026-12-02");
    expect(dayKey(at, "America/New_York")).toBe("2026-12-01");
    expect(dayKey(at, "UTC")).toBe("2026-12-01");
  });

  it("AC-79 c2 · two messages split by midnight in the reader's zone get two dividers", () => {
    // 18:28 and 18:32 UTC are 23:58 and 00:02 in Kolkata.
    const rows = [msg("2026-12-01T18:28:00Z"), msg("2026-12-01T18:32:00Z")];
    expect(kinds(layoutMessages(rows, { zone: "Asia/Kolkata", now: NOW }))).toEqual([
      "D",
      "M",
      "D",
      "M",
    ]);
    expect(kinds(layoutMessages(rows, UTC))).toEqual(["D", "M", "+"]);
  });

  it("AC-79 c3 · Today and Yesterday", () => {
    expect(dayLabel("2026-12-02", NOW, "UTC")).toBe("Today");
    expect(dayLabel("2026-12-01", NOW, "UTC")).toBe("Yesterday");
  });

  it("AC-79 c3 · Today is the reader's today: just after midnight in Kolkata, 1 Dec is Yesterday", () => {
    const now = new Date("2026-12-01T19:00:00Z"); // 00:30 on 2 Dec in Kolkata
    expect(dayLabel("2026-12-02", now, "Asia/Kolkata")).toBe("Today");
    expect(dayLabel("2026-12-01", now, "Asia/Kolkata")).toBe("Yesterday");
    expect(dayLabel("2026-12-01", now, "UTC")).toBe("Today");
  });

  it("AC-79 c4 · the weekday within the last 7 days, otherwise weekday, day and month", () => {
    expect(dayLabel("2026-11-30", NOW, "UTC")).toBe("Monday");
    expect(dayLabel("2026-11-26", NOW, "UTC")).toBe("Thursday"); // 6 days ago
    // 7 days ago is the same weekday as today, so it gets the full date.
    expect(dayLabel("2026-11-25", NOW, "UTC")).toBe("Wednesday, 25 November");
    expect(dayLabel("2026-10-01", NOW, "UTC")).toBe("Thursday, 1 October");
  });

  it("AC-79 c4 · the year shows when it isn't the current one", () => {
    expect(dayLabel("2025-12-30", NOW, "UTC")).toBe("Tuesday, 30 December 2025");
    const newYear = new Date("2027-01-02T12:00:00Z");
    expect(dayLabel("2026-12-31", newYear, "UTC")).toBe("Thursday");
    expect(dayLabel("2026-12-20", newYear, "UTC")).toBe("Sunday, 20 December 2026");
  });

  it("AC-79 c4 · a day after today (a skewed clock) gets its full date, never Today", () => {
    expect(dayLabel("2026-12-03", NOW, "UTC")).toBe("Thursday, 3 December");
  });

  it("AC-79 c5 · days count by the calendar across a DST change (Europe/London, 25 Oct 2026)", () => {
    // London leaves summer time at 02:00 on Sunday 25 October 2026; that day is 25 hours long.
    const now = new Date("2026-10-26T00:30:00Z"); // 00:30 Monday 26 Oct in London (GMT)
    expect(dayKey("2026-10-24T23:30:00Z", "Europe/London")).toBe("2026-10-25"); // 00:30 BST
    expect(dayKey("2026-10-25T23:30:00Z", "Europe/London")).toBe("2026-10-25"); // 23:30 GMT
    expect(dayLabel("2026-10-26", now, "Europe/London")).toBe("Today");
    expect(dayLabel("2026-10-25", now, "Europe/London")).toBe("Yesterday");
    expect(dayLabel("2026-10-24", now, "Europe/London")).toBe("Saturday");
  });

  it("AC-79 c5 · a spring-forward day (America/New_York, 8 Mar 2026) is still one day", () => {
    const rows = [msg("2026-03-08T06:30:00Z"), msg("2026-03-08T07:30:00Z", "arjun")]; // 01:30 EST, 03:30 EDT
    const days = layoutMessages(rows, { zone: "America/New_York", now: NOW }).filter(
      (item) => item.type === "day",
    );
    expect(days).toHaveLength(1);
  });

  it("AC-79 c2 · an unknown zone falls back to UTC instead of failing", () => {
    expect(readerZone("Not/AZone")).toBe("UTC");
    expect(readerZone(null)).toBe("UTC");
    expect(readerZone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(dayKey("2026-12-01T23:30:00Z", "Not/AZone")).toBe("2026-12-01");
  });

  it("AC-79 c1 · the 'New messages' line goes after the day's divider, never before it", () => {
    const rows = [msg("2026-12-01T09:00:00Z"), msg("2026-12-02T09:00:00Z")];
    expect(kinds(layoutMessages(rows, { ...UTC, firstUnreadId: rows[1].id }))).toEqual([
      "D",
      "M",
      "D",
      "N",
      "M",
    ]);
  });
});
