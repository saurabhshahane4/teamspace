import { describe, expect, it } from "vitest";
import { PostMessageBody } from "./messages";
import { MessageCreated } from "./realtime";

describe("PostMessageBody", () => {
  const clientMsgId = "5f0c4d1e-8a3b-4c2d-9e1f-0a1b2c3d4e5f";

  it("trims the body and defaults parentId to null", () => {
    expect(PostMessageBody.parse({ body: "  hi  ", clientMsgId })).toEqual({
      body: "hi",
      clientMsgId,
      parentId: null,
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
