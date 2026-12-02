import { describe, expect, it } from "vitest";
import { decideThread, type ThreadFacts } from "./follows";

// Slice 18 (docs/plans/slice-18.md §3.4) · the authorize() matrix for following a thread (AC-90)
// and marking a message unread (AC-88). Mirrors set_thread_follow and mark_unread, which pgTAP tests.

const WS = "b0000000-0000-4000-8000-000000000001";
const message = { deleted: false, topLevel: true, system: false, replyCount: 2 };
const member: ThreadFacts = {
  message,
  workspaceId: WS,
  role: "member",
  canReadChannel: true,
  isChannelMember: true,
};

describe("decideThread", () => {
  it("AC-90 c4 · a member who can read the thread may follow and unfollow it", () => {
    expect(decideThread("thread.follow", member)).toEqual({ allowed: true, workspaceId: WS });
    expect(decideThread("thread.unfollow", member)).toEqual({ allowed: true, workspaceId: WS });
  });

  it("AC-90 c4 · reading a public channel without joining it is enough to follow", () => {
    const reader = { ...member, isChannelMember: false };
    expect(decideThread("thread.follow", reader).allowed).toBe(true);
  });

  it("AC-37 c1 · someone who can't read the conversation gets message_not_found, audited in their workspace", () => {
    const outsider = { ...member, canReadChannel: false, isChannelMember: false };
    expect(decideThread("thread.follow", outsider)).toEqual({
      allowed: false,
      code: "message_not_found",
      workspaceId: WS,
    });
    expect(decideThread("message.mark_unread", outsider)).toMatchObject({
      code: "message_not_found",
    });
  });

  it("AC-37 c1 · someone outside the workspace gets no workspace for an audit row", () => {
    const stranger = { ...member, role: null, canReadChannel: false, isChannelMember: false };
    expect(decideThread("thread.follow", stranger)).toEqual({
      allowed: false,
      code: "message_not_found",
      workspaceId: null,
    });
  });

  it("AC-90 c4 · an unknown message, or a system line, is not found", () => {
    expect(decideThread("thread.follow", { ...member, message: null })).toMatchObject({
      code: "message_not_found",
    });
    expect(
      decideThread("thread.follow", { ...member, message: { ...message, system: true } }),
    ).toMatchObject({ code: "message_not_found" });
  });

  it("AC-90 c4 · a reply is no thread of its own", () => {
    const reply = { ...member, message: { ...message, topLevel: false } };
    expect(decideThread("thread.follow", reply)).toMatchObject({ code: "validation_failed" });
  });

  it("AC-36 · a deleted parent keeps its thread while it has replies", () => {
    const deleted = { ...member, message: { ...message, deleted: true } };
    expect(decideThread("thread.follow", deleted).allowed).toBe(true);
    const empty = { ...member, message: { ...message, deleted: true, replyCount: 0 } };
    expect(decideThread("thread.follow", empty)).toMatchObject({ code: "message_not_found" });
  });

  it("AC-88 c3 · marking unread needs a channel member and a live top-level message", () => {
    expect(decideThread("message.mark_unread", member).allowed).toBe(true);
    expect(
      decideThread("message.mark_unread", { ...member, isChannelMember: false }),
    ).toMatchObject({ code: "not_a_member" });
    expect(
      decideThread("message.mark_unread", { ...member, message: { ...message, topLevel: false } }),
    ).toMatchObject({ code: "validation_failed" });
    expect(
      decideThread("message.mark_unread", { ...member, message: { ...message, deleted: true } }),
    ).toMatchObject({ code: "message_not_found" });
  });
});
