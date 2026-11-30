import { describe, expect, it } from "vitest";
import {
  MembershipChanged,
  MessageCreated,
  parseJoinRequestCreated,
  parseJoinRequestDecided,
  parseMentionCreated,
  parsePresenceState,
  parseReadStateUpdated,
  parseTyping,
  typingTopic,
} from "./realtime";

// Supabase Realtime adds the realtime.messages row id to every payload sent with realtime.send(),
// as seen on the local stack: {"v":1,"id":"…","type":"mention.created",…}. Before this was
// handled, every mention.created was dropped on the client and the badge never rose (PR #35).

const realtimeId = "fb15002d-7697-4ccd-8c4c-4bbd345e4f96";
const ids = {
  channelId: "c0000000-0000-4000-8000-000000000001",
  messageId: "c0000000-0000-4000-8000-000000000009",
};

describe("realtime event contracts", () => {
  it("AC-23 · mention.created parses with the id Realtime adds to database broadcasts", () => {
    const payload = { v: 1, id: realtimeId, type: "mention.created", ...ids };
    expect(parseMentionCreated(payload)).toEqual({ v: 1, type: "mention.created", ...ids });
  });

  it("AC-23 · mention.created passes on ids only, whatever else the payload carries", () => {
    const payload = { v: 1, type: "mention.created", ...ids, body: "hi <@x>" };
    expect(parseMentionCreated(payload)).not.toHaveProperty("body");
  });

  it("AC-23 · a payload off the contract is dropped", () => {
    expect(parseMentionCreated(null)).toBeNull();
    expect(parseMentionCreated("mention.created")).toBeNull();
    expect(parseMentionCreated({ v: 2, type: "mention.created", ...ids })).toBeNull();
    expect(
      parseMentionCreated({ v: 1, type: "mention.created", ...ids, messageId: "1" }),
    ).toBeNull();
  });

  it("AC-12 · membership.changed parses with the id Realtime adds to database broadcasts", () => {
    const payload = { v: 1, id: realtimeId, type: "membership.changed", change: "added", ...ids };
    expect(MembershipChanged.safeParse(payload).success).toBe(true);
  });
});

describe("Slice 6 event contracts", () => {
  it("AC-27 · read_state.updated payload parses with the Realtime id and rejects message content", () => {
    const payload = {
      v: 1,
      id: realtimeId,
      type: "read_state.updated",
      channelId: ids.channelId,
      lastReadSeq: 42,
    };
    expect(parseReadStateUpdated(payload)).toEqual({
      v: 1,
      type: "read_state.updated",
      channelId: ids.channelId,
      lastReadSeq: 42,
    });
    expect(parseReadStateUpdated({ ...payload, body: "the budget is…" })).not.toHaveProperty(
      "body",
    );
    expect(parseReadStateUpdated({ ...payload, lastReadSeq: -1 })).toBeNull();
    expect(parseReadStateUpdated({ ...payload, channelId: "general" })).toBeNull();
    expect(parseReadStateUpdated(null)).toBeNull();
  });

  it("AC-25 · typing carries a user id only", () => {
    const userId = "a0000000-0000-4000-8000-000000000004";
    expect(parseTyping({ userId, body: "draft text" })).toEqual({ userId });
    expect(parseTyping({ userId: "vikram" })).toBeNull();
    expect(parseTyping(undefined)).toBeNull();
  });

  it("AC-25 · typing goes on its own topic, typing:{channelId}, not channel:{id} (ADR-0015)", () => {
    expect(typingTopic(ids.channelId)).toBe(`typing:${ids.channelId}`);
  });

  it("AC-24 · presence state is a user id and online or away", () => {
    const userId = "a0000000-0000-4000-8000-000000000004";
    expect(parsePresenceState({ userId, status: "away", presence_ref: "x" })).toEqual({
      userId,
      status: "away",
    });
    expect(parsePresenceState({ userId, status: "busy" })).toBeNull();
    expect(parsePresenceState({ status: "online" })).toBeNull();
  });
});

// Slice 7 · join requests (docs/api.md §6; data-model §7.2). Ids only.
describe("join request events", () => {
  const requestId = "d0000000-0000-4000-8000-000000000001";

  it("AC-33 · join_request.created parses with Realtime's id and passes on requestId only", () => {
    const payload = { v: 1, id: realtimeId, type: "join_request.created", requestId, name: "x" };
    expect(parseJoinRequestCreated(payload)).toEqual({
      v: 1,
      type: "join_request.created",
      requestId,
    });
  });

  it("AC-33 · join_request.decided parses with Realtime's id and passes on ids and status only", () => {
    for (const status of ["approved", "declined", "expired", "cancelled"] as const) {
      const payload = {
        v: 1,
        id: realtimeId,
        type: "join_request.decided",
        requestId,
        channelId: ids.channelId,
        status,
        body: "secret",
      };
      expect(parseJoinRequestDecided(payload)).toEqual({
        v: 1,
        type: "join_request.decided",
        requestId,
        channelId: ids.channelId,
        status,
      });
    }
  });

  it("AC-33 · join request payloads off the contract are dropped", () => {
    expect(parseJoinRequestCreated(null)).toBeNull();
    expect(
      parseJoinRequestCreated({ v: 1, type: "join_request.created", requestId: "1" }),
    ).toBeNull();
    expect(
      parseJoinRequestDecided({
        v: 1,
        type: "join_request.decided",
        requestId,
        channelId: ids.channelId,
        status: "pending",
      }),
    ).toBeNull();
  });
});

describe("message.created kind (Slice 13)", () => {
  const base = {
    type: "message.created",
    messageId: ids.messageId,
    parentId: null,
    authorId: "a0000000-0000-4000-8000-000000000002",
    seq: 3,
    changeSeq: 3,
    v: 1,
  };

  it("AC-64 c7 · carries kind: system for a system line and parses with Realtime's own id", () => {
    const parsed = MessageCreated.safeParse({ ...base, kind: "system", id: realtimeId });
    expect(parsed.success && parsed.data.kind).toBe("system");
  });

  it("AC-64 c7 · an event without a kind (an older server) is a user message; an unknown kind is refused", () => {
    const old = MessageCreated.safeParse(base);
    expect(old.success && old.data.kind).toBe("user");
    expect(MessageCreated.safeParse({ ...base, kind: "bot" }).success).toBe(false);
  });
});
