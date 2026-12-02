import { describe, expect, it } from "vitest";
import { canMarkUnreadRow } from "@/components/channel/mark-unread-action";
import { canFollowRow } from "@/components/channel/thread-follow-action";
import { MarkConversationsRead, parseThreadChanged } from "@/lib/contracts/catch-up";
import { parseReadStateUpdated } from "@/lib/contracts/realtime";
import type { Row } from "@/lib/messages/apply";
import { applyUnreadEvent } from "@/lib/unreads";
import { liveUnreadConversations, markAllItems, moreLine } from "./mark";

// Slice 18 (docs/plans/slice-18.md §3.4) · the client rules for Unreads, Threads, following and
// marking unread (AC-86 to AC-90).

const ME = "a0000000-0000-4000-8000-000000000002";
const GENERAL = "c0000000-0000-4000-8000-000000000001";
const DM = "c0000000-0000-4000-8000-0000000000d1";
const THREAD = "d0000000-0000-4000-8000-000000000001";

const row = (over: Partial<Row> = {}): Row => ({
  id: THREAD,
  channelId: GENERAL,
  parentId: null,
  author: { id: ME, displayName: "Priya", avatarColor: 1, role: "member" },
  body: "hello",
  seq: 7,
  changeSeq: 7,
  createdAt: "2026-12-02T10:00:00.000Z",
  editedAt: null,
  deleted: false,
  replyCount: 0,
  lastReplyAt: null,
  mentions: [],
  attachments: [],
  kind: "user",
  system: null,
  ...over,
});

describe("Unreads entry and view (AC-86, AC-89)", () => {
  it("AC-89 c1 · counts conversations with unread messages, leaving out muted ones without a mention (AC-53)", () => {
    const unread = { [GENERAL]: { count: 3 }, [DM]: { count: 1 }, other: { count: 0 } };
    expect(liveUnreadConversations(unread, {}, () => false)).toBe(2);
    expect(liveUnreadConversations(unread, {}, (id) => id === GENERAL)).toBe(1);
    expect(liveUnreadConversations(unread, { [GENERAL]: 1 }, (id) => id === GENERAL)).toBe(2);
  });

  it("AC-86 c3 · Mark all as read sends each conversation up to the newest seq shown", () => {
    expect(
      markAllItems([
        { id: GENERAL, newestSeq: 12 },
        { id: DM, newestSeq: 4 },
      ]),
    ).toEqual([
      { channelId: GENERAL, seq: 12 },
      { channelId: DM, seq: 4 },
    ]);
  });

  it("AC-86 c1 · the link to the rest names how many are left", () => {
    expect(moreLine(1, "general")).toBe("1 earlier unread message in general");
    expect(moreLine(12, "general")).toBe("12 earlier unread messages in general");
  });

  it("AC-86 c3 · the mark-read body takes 1 to 500 conversations with whole, non-negative seqs", () => {
    expect(
      MarkConversationsRead.safeParse({ conversations: [{ channelId: GENERAL, seq: 3 }] }).success,
    ).toBe(true);
    expect(MarkConversationsRead.safeParse({ conversations: [] }).success).toBe(false);
    expect(
      MarkConversationsRead.safeParse({ conversations: [{ channelId: GENERAL, seq: -1 }] }).success,
    ).toBe(false);
    expect(
      MarkConversationsRead.safeParse({ conversations: [{ channelId: "general", seq: 1 }] })
        .success,
    ).toBe(false);
    const many = Array.from({ length: 501 }, () => ({ channelId: GENERAL, seq: 1 }));
    expect(MarkConversationsRead.safeParse({ conversations: many }).success).toBe(false);
  });
});

describe("Mark unread (AC-88)", () => {
  it("AC-88 c2 · read_state.updated carries back: true only when the position moved back", () => {
    const back = parseReadStateUpdated({
      type: "read_state.updated",
      channelId: GENERAL,
      lastReadSeq: 4,
      back: true,
      v: 1,
      id: "x",
    });
    expect(back).toEqual({
      type: "read_state.updated",
      channelId: GENERAL,
      lastReadSeq: 4,
      back: true,
      v: 1,
    });
    const forward = parseReadStateUpdated({
      type: "read_state.updated",
      channelId: GENERAL,
      lastReadSeq: 9,
      v: 1,
    });
    expect(forward?.back).toBeUndefined();
  });

  it("AC-88 c2 · a move back re-reads the counts, even where the count was 0", () => {
    const counts = { [GENERAL]: { count: 0, newestSeq: null } };
    const event = {
      type: "read_state.updated" as const,
      channelId: GENERAL,
      lastReadSeq: 4,
      back: true as const,
      v: 1 as const,
    };
    expect(applyUnreadEvent(counts, event, { viewerId: ME, readingChannelId: null })).toEqual({
      counts,
      reread: true,
    });
  });

  it("AC-88 c3 · offered to members on settled, live, top-level messages only", () => {
    expect(canMarkUnreadRow(row(), true)).toBe(true);
    expect(canMarkUnreadRow(row(), false)).toBe(false);
    expect(canMarkUnreadRow(row({ parentId: THREAD, id: "r" }), true)).toBe(false);
    expect(canMarkUnreadRow(row({ status: "sending" }), true)).toBe(false);
    expect(canMarkUnreadRow(row({ deleted: true }), true)).toBe(false);
    expect(canMarkUnreadRow(row({ kind: "system" }), true)).toBe(false);
  });
});

describe("Following (AC-87, AC-90)", () => {
  it("AC-90 c3 · Follow thread is offered on a message with a thread, or one already followed", () => {
    expect(canFollowRow(row(), new Set())).toBe(false);
    expect(canFollowRow(row({ replyCount: 2 }), new Set())).toBe(true);
    expect(canFollowRow(row(), new Set([THREAD]))).toBe(true);
    expect(canFollowRow(row({ parentId: GENERAL, replyCount: 2 }), new Set())).toBe(false);
    expect(canFollowRow(row({ replyCount: 2, status: "failed" }), new Set())).toBe(false);
  });

  it("AC-90 c7 · thread.changed is the thread id only; anything else is refused", () => {
    expect(
      parseThreadChanged({ type: "thread.changed", threadId: THREAD, v: 1, id: "realtime" }),
    ).toEqual({ type: "thread.changed", threadId: THREAD, v: 1 });
    expect(parseThreadChanged({ type: "thread.changed", threadId: "nope", v: 1 })).toBeNull();
    expect(parseThreadChanged(null)).toBeNull();
  });
});
