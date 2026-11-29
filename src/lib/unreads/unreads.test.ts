import { describe, expect, it } from "vitest";
import type { MessageCreated, ReadStateUpdated } from "@/lib/contracts/realtime";
import {
  applyUnreadEvent,
  firstUnreadIndex,
  formatUnread,
  type UnreadEvent,
  type UnreadState,
} from "./index";

// Slice 6 PR 3 · 3.4 (docs/plans/slice-6.md). ADR-0008: counts load from sidebar_state, then
// move from message.created and read_state.updated.

const ME = "a0000000-0000-4000-8000-000000000002";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const OPS = "c0000000-0000-4000-8000-0000000000a1";
const DESIGN = "c0000000-0000-4000-8000-0000000000a2";

type Created = Extract<UnreadEvent, MessageCreated>;
// The channel id comes from the channel:{id} topic, not the payload (api.md §6).
const created = (over: Partial<Created> = {}): Created => ({
  type: "message.created",
  messageId: "d0000000-0000-4000-8000-000000000001",
  channelId: OPS,
  parentId: null,
  authorId: VIKRAM,
  kind: "user",
  seq: 10,
  changeSeq: 10,
  v: 1,
  ...over,
});

const readState = (channelId: string, lastReadSeq: number): ReadStateUpdated => ({
  type: "read_state.updated",
  channelId,
  lastReadSeq,
  v: 1,
});

const loaded: UnreadState = {
  [OPS]: { count: 0, newestSeq: null },
  [DESIGN]: { count: 3, newestSeq: null },
};
const options = { viewerId: ME, readingChannelId: null };

describe("formatUnread", () => {
  it("AC-26 · formatUnread shows 99+ above 99", () => {
    expect(formatUnread(1)).toBe("1");
    expect(formatUnread(99)).toBe("99");
    expect(formatUnread(100)).toBe("99+");
    expect(formatUnread(4000)).toBe("99+");
  });
});

describe("firstUnreadIndex", () => {
  it("AC-27 · is the first message after the visit's last_read_seq, or -1", () => {
    const list = [{ seq: 3 }, { seq: 5 }, { seq: 8 }];
    expect(firstUnreadIndex(list, 0)).toBe(0);
    expect(firstUnreadIndex(list, 4)).toBe(1);
    expect(firstUnreadIndex(list, 5)).toBe(2);
    expect(firstUnreadIndex(list, 8)).toBe(-1);
    expect(firstUnreadIndex([], 0)).toBe(-1);
  });
});

describe("applyUnreadEvent", () => {
  it("AC-26 · applyUnreadEvent counts others' top-level messages only", () => {
    const one = applyUnreadEvent(loaded, created({ seq: 10 }), options);
    expect(one).toEqual({
      counts: { ...loaded, [OPS]: { count: 1, newestSeq: 10 } },
      reread: false,
    });

    const two = applyUnreadEvent(one.counts, created({ seq: 11 }), options);
    expect(two.counts[OPS]).toEqual({ count: 2, newestSeq: 11 });

    // Their own message, a thread reply, and a channel the sidebar doesn't list: no change.
    for (const event of [
      created({ authorId: ME, seq: 12 }),
      created({ parentId: "d0000000-0000-4000-8000-000000000009", seq: 13 }),
      created({ channelId: "c0000000-0000-4000-8000-0000000000ff", seq: 14 }),
    ])
      expect(applyUnreadEvent(two.counts, event, options)).toEqual({
        counts: two.counts,
        reread: false,
      });
  });

  it("AC-64 c6 · a system line (a topic change) is not an unread message", () => {
    const line = created({ kind: "system", seq: 15 });
    expect(applyUnreadEvent(loaded, line, options)).toEqual({ counts: loaded, reread: false });
    // A message that follows still counts, from its own seq.
    const next = applyUnreadEvent(loaded, created({ seq: 16 }), options);
    expect(next.counts[OPS]).toEqual({ count: 1, newestSeq: 16 });
  });

  it("AC-26 · the channel being read (open, visible, newest in view) doesn't count", () => {
    const result = applyUnreadEvent(loaded, created(), { viewerId: ME, readingChannelId: OPS });
    expect(result.counts[OPS].count).toBe(0);
  });

  it("AC-27 · read_state.updated at or past the newest counted message clears the count", () => {
    const counted = applyUnreadEvent(loaded, created({ seq: 10 }), options).counts;
    expect(applyUnreadEvent(counted, readState(OPS, 10), options)).toEqual({
      counts: { ...counted, [OPS]: { count: 0, newestSeq: null } },
      reread: false,
    });
  });

  it("AC-27 · read_state.updated that may leave unreads asks for a re-read", () => {
    const counted = applyUnreadEvent(loaded, created({ seq: 10 }), options).counts;
    // Behind the newest live message.
    expect(applyUnreadEvent(counted, readState(OPS, 9), options).reread).toBe(true);
    // Counts from sidebar_state only: which seqs they cover isn't known on the client.
    expect(applyUnreadEvent(loaded, readState(DESIGN, 50), options).reread).toBe(true);
    // Nothing unread: nothing to do.
    expect(applyUnreadEvent(loaded, readState(OPS, 50), options)).toEqual({
      counts: loaded,
      reread: false,
    });
  });
});
