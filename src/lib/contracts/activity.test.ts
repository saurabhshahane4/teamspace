import { describe, expect, it } from "vitest";
import {
  ActivityRead,
  checkDndUntil,
  DndBody,
  MAX_DND_HOURS,
  parseActivityCreated,
  parseActivityRead,
  parseDndChanged,
  parseMuteChanged,
} from "./activity";

// AC-51 to AC-54 · bodies and events of Slice 11 (docs/api.md §3.5a, §3.7, §6).
const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";

describe("ActivityRead", () => {
  it("AC-51 c1 · takes 1 to 100 message ids and nothing else", () => {
    expect(ActivityRead.safeParse({ messageIds: [ID] }).success).toBe(true);
    expect(ActivityRead.safeParse({ messageIds: Array(100).fill(ID) }).success).toBe(true);
    expect(ActivityRead.safeParse({ messageIds: [] }).success).toBe(false);
    expect(ActivityRead.safeParse({ messageIds: Array(101).fill(ID) }).success).toBe(false);
    expect(ActivityRead.safeParse({ messageIds: ["nope"] }).success).toBe(false);
    expect(ActivityRead.safeParse({ messageIds: [ID], extra: 1 }).success).toBe(false);
  });
});

describe("DndBody and checkDndUntil", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");

  it("AC-54 c1 · takes a time or null, nothing else", () => {
    expect(DndBody.safeParse({ until: null }).success).toBe(true);
    expect(DndBody.safeParse({ until: "2026-11-29T11:00:00Z" }).success).toBe(true);
    expect(DndBody.safeParse({ until: "2026-11-29T11:00:00+05:30" }).success).toBe(true);
    expect(DndBody.safeParse({ until: "tomorrow" }).success).toBe(false);
    expect(DndBody.safeParse({}).success).toBe(false);
    expect(DndBody.safeParse({ until: null, minutes: 5 }).success).toBe(false);
  });

  it("AC-54 c1 · a time in the future up to 72 hours away is fine; null always is", () => {
    expect(checkDndUntil(null, now)).toBeNull();
    expect(checkDndUntil("2026-11-29T10:00:01Z", now)).toBeNull();
    expect(checkDndUntil(new Date(now + MAX_DND_HOURS * 3_600_000).toISOString(), now)).toBeNull();
  });

  it("AC-54 c1 · the past, now, and more than 72 hours away are refused", () => {
    expect(checkDndUntil("2026-11-29T09:59:00Z", now)).toMatch(/future/);
    expect(checkDndUntil("2026-11-29T10:00:00Z", now)).toMatch(/future/);
    expect(
      checkDndUntil(new Date(now + MAX_DND_HOURS * 3_600_000 + 1_000).toISOString(), now),
    ).toMatch(/72 hours/);
  });
});

describe("event parsers keep the contract's keys only", () => {
  it("AC-51 c3 · activity.created and activity.read", () => {
    expect(
      parseActivityCreated({
        type: "activity.created",
        messageId: ID,
        channelId: ID2,
        v: 1,
        id: "x",
      }),
    ).toEqual({ type: "activity.created", messageId: ID, channelId: ID2, v: 1 });
    expect(parseActivityCreated({ type: "activity.created", messageId: ID, v: 1 })).toBeNull();
    expect(parseActivityRead({ type: "activity.read", messageId: ID, v: 1, id: "x" })).toEqual({
      type: "activity.read",
      messageId: ID,
      v: 1,
    });
    expect(parseActivityRead({ type: "activity.read", messageId: "nope", v: 1 })).toBeNull();
  });

  it("AC-53 c1 · mute.changed", () => {
    expect(
      parseMuteChanged({ type: "mute.changed", channelId: ID, muted: true, v: 1, id: "x" }),
    ).toEqual({ type: "mute.changed", channelId: ID, muted: true, v: 1 });
    expect(
      parseMuteChanged({ type: "mute.changed", channelId: ID, muted: "yes", v: 1 }),
    ).toBeNull();
  });

  it("AC-54 c1 · dnd.changed carries the user id and no end time", () => {
    expect(parseDndChanged({ type: "dnd.changed", userId: ID, v: 1, id: "x" })).toEqual({
      type: "dnd.changed",
      userId: ID,
      v: 1,
    });
    expect(parseDndChanged(null)).toBeNull();
    expect(parseDndChanged("dnd.changed")).toBeNull();
  });
});
