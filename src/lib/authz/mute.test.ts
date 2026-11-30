import { describe, expect, it } from "vitest";
import { decide, type ChannelFacts } from "./authorize";

// AC-53 · who may mute (PRD §2.2: anyone who is in the channel or conversation, whatever their role).
const channel = (
  overrides: Partial<NonNullable<ChannelFacts["channel"]>> = {},
): ChannelFacts["channel"] => ({
  workspaceId: "ws",
  visibility: "public",
  kind: "channel",
  ...overrides,
});

describe("decide channel.mute", () => {
  it("AC-53 c1 · a channel member of any role may mute", () => {
    for (const role of ["member", "admin", "guest"] as const) {
      expect(decide("channel.mute", { channel: channel(), isChannelMember: true, role })).toEqual({
        allowed: true,
        workspaceId: "ws",
      });
    }
  });

  it("AC-53 c2 · a member or admin who isn't in a public channel gets not_a_member", () => {
    expect(
      decide("channel.mute", { channel: channel(), isChannelMember: false, role: "member" }),
    ).toMatchObject({ allowed: false, code: "not_a_member" });
    expect(
      decide("channel.mute", { channel: channel(), isChannelMember: false, role: "admin" }),
    ).toMatchObject({ allowed: false, code: "not_a_member" });
  });

  it("AC-53 c2 · a member or admin outside a private channel gets channel_not_found, not a hint it exists (AC-37)", () => {
    for (const role of ["member", "admin"] as const) {
      expect(
        decide("channel.mute", {
          channel: channel({ visibility: "private" }),
          isChannelMember: false,
          role,
        }),
      ).toMatchObject({ allowed: false, code: "channel_not_found" });
    }
  });

  it("AC-53 c2 · a guest outside the channel and an outsider get channel_not_found (AC-37)", () => {
    expect(
      decide("channel.mute", { channel: channel(), isChannelMember: false, role: "guest" }),
    ).toMatchObject({ allowed: false, code: "channel_not_found" });
    expect(
      decide("channel.mute", { channel: channel(), isChannelMember: false, role: null }),
    ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });

  it("AC-53 c2 · a channel that doesn't exist is channel_not_found with no workspace to audit", () => {
    expect(
      decide("channel.mute", { channel: null, isChannelMember: false, role: "member" }),
    ).toEqual({
      allowed: false,
      code: "channel_not_found",
      workspaceId: null,
    });
  });

  it("AC-53 c3 · a participant may mute a conversation", () => {
    for (const kind of ["dm", "group_dm"] as const) {
      expect(
        decide("channel.mute", {
          channel: channel({ visibility: "private", kind }),
          isChannelMember: true,
          role: "member",
        }),
      ).toMatchObject({ allowed: true });
    }
  });

  it("AC-45 c1 · an admin who isn't a participant gets channel_not_found for a conversation", () => {
    expect(
      decide("channel.mute", {
        channel: channel({ visibility: "private", kind: "dm" }),
        isChannelMember: false,
        role: "admin",
      }),
    ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });
});
