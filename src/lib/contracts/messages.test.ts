import { describe, expect, it } from "vitest";
import { EditMessageBody, MarkMentionsSeenBody, PostMessageBody } from "./messages";
import { MentionCreated, MessageCreated, MessageDeleted, MessageUpdated } from "./realtime";

describe("PostMessageBody", () => {
  const clientMsgId = "5f0c4d1e-8a3b-4c2d-9e1f-0a1b2c3d4e5f";

  it("trims the body and defaults parentId to null", () => {
    expect(PostMessageBody.parse({ body: "  hi  ", clientMsgId })).toEqual({
      body: "hi",
      clientMsgId,
      parentId: null,
      attachmentIds: [],
    });
  });

  it("rejects an empty body, a non-uuid clientMsgId and unknown fields", () => {
    expect(PostMessageBody.safeParse({ body: "   ", clientMsgId }).success).toBe(false);
    expect(PostMessageBody.safeParse({ body: "hi", clientMsgId: "1" }).success).toBe(false);
    expect(PostMessageBody.safeParse({ body: "hi", clientMsgId, html: "<b>" }).success).toBe(false);
  });
});

describe("MessageCreated (realtime, ids only)", () => {
  it("parses the trigger's payload and carries no message content", () => {
    const payload = {
      type: "message.created",
      messageId: "5f0c4d1e-8a3b-4c2d-9e1f-0a1b2c3d4e5f",
      parentId: null,
      authorId: "a0000000-0000-4000-8000-000000000002",
      seq: 6,
      changeSeq: 6,
      v: 1,
    };
    const event = MessageCreated.parse(payload);
    expect(event).not.toHaveProperty("body");
    expect(MessageCreated.safeParse({ ...payload, v: 2 }).success).toBe(false);
  });
});

describe("EditMessageBody", () => {
  it("AC-18 · trims the body", () => {
    expect(EditMessageBody.parse({ body: "  fixed  " })).toEqual({ body: "fixed" });
  });

  it("AC-18 · rejects unknown fields; an empty body is the database's call (AC-55: files may remain)", () => {
    expect(EditMessageBody.safeParse({ body: "   " }).success).toBe(true);
    expect(EditMessageBody.safeParse({}).success).toBe(false);
    expect(EditMessageBody.safeParse({ body: "hi", clientMsgId: "x" }).success).toBe(false);
  });

  it("AC-41 · leaves the 4,000-character limit to the function (413, not 400)", () => {
    expect(EditMessageBody.safeParse({ body: "a".repeat(4001) }).success).toBe(true);
  });
});

describe("MessageUpdated and MessageDeleted (realtime, ids only)", () => {
  const ids = {
    messageId: "5f0c4d1e-8a3b-4c2d-9e1f-0a1b2c3d4e5f",
    parentId: null,
    changeSeq: 7,
    v: 1,
  };

  it("AC-18 · parse the trigger's payloads and carry no message content", () => {
    const updated = MessageUpdated.parse({ type: "message.updated", ...ids });
    const deleted = MessageDeleted.parse({ type: "message.deleted", ...ids });
    expect(updated).not.toHaveProperty("body");
    expect(deleted).not.toHaveProperty("body");
  });

  it("AC-18 · reject the other event type and another version", () => {
    expect(MessageUpdated.safeParse({ type: "message.deleted", ...ids }).success).toBe(false);
    expect(MessageDeleted.safeParse({ type: "message.deleted", ...ids, v: 2 }).success).toBe(false);
  });
});

describe("MentionCreated (realtime, ids only)", () => {
  const payload = {
    type: "mention.created",
    messageId: "5f0c4d1e-8a3b-4c2d-9e1f-0a1b2c3d4e5f",
    channelId: "c0000000-0000-4000-8000-000000000001",
    v: 1,
  };

  it("AC-23 · mention.created payload parses and rejects extra content", () => {
    expect(MentionCreated.parse(payload)).toEqual(payload);
    expect(MentionCreated.safeParse({ ...payload, body: "hi <@x>" }).success).toBe(false);
    expect(MentionCreated.safeParse({ ...payload, v: 2 }).success).toBe(false);
    expect(MentionCreated.safeParse({ ...payload, messageId: "1" }).success).toBe(false);
  });
});

describe("MarkMentionsSeenBody", () => {
  const id = "5f0c4d1e-8a3b-4c2d-9e1f-0a1b2c3d4e5f";

  it("AC-23 · takes 1 to 100 message ids and nothing else", () => {
    expect(MarkMentionsSeenBody.parse({ messageIds: [id] })).toEqual({ messageIds: [id] });
    expect(MarkMentionsSeenBody.safeParse({ messageIds: [] }).success).toBe(false);
    expect(MarkMentionsSeenBody.safeParse({ messageIds: Array(101).fill(id) }).success).toBe(false);
    expect(MarkMentionsSeenBody.safeParse({ messageIds: ["1"] }).success).toBe(false);
    expect(MarkMentionsSeenBody.safeParse({ messageIds: [id], userId: id }).success).toBe(false);
  });
});
