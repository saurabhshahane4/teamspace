import { describe, expect, it } from "vitest";
import { decide } from "./authorize";

// ADR-0004 layer 2 · Slice 0 has one action, channel.post. The full PRD §2.2 matrix is Slice 1.
describe("decide · channel.post", () => {
  const channel = { workspaceId: "ws" };

  it("allows a channel member, whatever their workspace role", () => {
    for (const role of ["member", "admin", "guest"] as const)
      expect(decide("channel.post", { channel, isChannelMember: true, role })).toEqual({
        allowed: true,
        workspaceId: "ws",
      });
  });

  it("denies a workspace member or admin who isn't in the channel with not_a_member", () => {
    for (const role of ["member", "admin"] as const)
      expect(decide("channel.post", { channel, isChannelMember: false, role })).toEqual({
        allowed: false,
        code: "not_a_member",
        workspaceId: "ws",
      });
  });

  it("hides the channel from a guest or an outsider who isn't in it (channel_not_found)", () => {
    for (const role of ["guest", null] as const)
      expect(decide("channel.post", { channel, isChannelMember: false, role })).toMatchObject({
        allowed: false,
        code: "channel_not_found",
      });
  });

  it("denies a missing or deleted channel with channel_not_found and no workspace", () => {
    expect(decide("channel.post", { channel: null, isChannelMember: false, role: null })).toEqual({
      allowed: false,
      code: "channel_not_found",
      workspaceId: null,
    });
  });
});
