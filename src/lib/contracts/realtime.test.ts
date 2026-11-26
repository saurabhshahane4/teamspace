import { describe, expect, it } from "vitest";
import { MembershipChanged, parseMentionCreated } from "./realtime";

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
