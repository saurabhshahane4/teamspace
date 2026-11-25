import { describe, expect, it } from "vitest";
import { type Action, decide } from "./authorize";

// ADR-0004 layer 2 · the PRD §2.2 matrix for the channel actions.
describe("decide · channel.post", () => {
  const channel = { workspaceId: "ws", visibility: "private" as const };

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

type Role = "member" | "admin" | "guest" | null;
type Visibility = "public" | "private";

// PRD §2.2 rows as [action, visibility, role, isChannelMember, expected]. "allow" or an error code.
const MATRIX: [string, Visibility, Role, boolean, string][] = [
  // Open a channel (GET /api/channels/:id): AC-07, AC-37
  ["channel.read", "private", "member", false, "allow"], // name and lock only (preview)
  ["channel.read", "private", "admin", false, "allow"], // name, lock and Join
  ["channel.read", "private", "guest", false, "channel_not_found"],
  ["channel.read", "private", null, false, "channel_not_found"],
  ["channel.read", "private", "guest", true, "allow"],
  ["channel.read", "public", "member", false, "allow"],
  ["channel.read", "public", "guest", false, "channel_not_found"],
  // Join: AC-06, AC-14 (6)
  ["channel.join", "private", "admin", false, "allow"],
  ["channel.join", "private", "member", false, "forbidden_role"],
  ["channel.join", "private", "guest", false, "channel_not_found"],
  ["channel.join", "private", null, false, "channel_not_found"],
  ["channel.join", "public", "member", false, "allow"],
  ["channel.join", "public", "admin", false, "allow"],
  ["channel.join", "public", "guest", false, "channel_not_found"],
  ["channel.join", "private", "admin", true, "already_member"],
  // Add someone to a private channel: AC-08, AC-14 (5)
  ["channel.add_member", "private", "member", true, "allow"],
  ["channel.add_member", "private", "admin", false, "allow"],
  ["channel.add_member", "private", "member", false, "not_a_member"],
  ["channel.add_member", "private", "guest", true, "forbidden_role"],
  ["channel.add_member", "private", "guest", false, "channel_not_found"],
  ["channel.add_member", "private", null, false, "channel_not_found"],
  ["channel.add_member", "public", "member", true, "forbidden_role"], // not specified; refused
  ["channel.add_member", "public", "admin", false, "allow"],
  // Leave: AC-10, AC-15
  ["channel.leave", "private", "member", true, "allow"],
  ["channel.leave", "private", "guest", true, "allow"],
  ["channel.leave", "public", "admin", true, "allow"],
  ["channel.leave", "private", "member", false, "not_a_member"],
  ["channel.leave", "private", "guest", false, "channel_not_found"],
];

describe("decide · PRD §2.2 channel matrix", () => {
  it.each(MATRIX)(
    "%s on a %s channel as %s (in channel: %s) → %s",
    (action, visibility, role, isChannelMember, expected) => {
      const decision = decide(action as Action, {
        channel: { workspaceId: "ws", visibility },
        isChannelMember,
        role,
      });
      if (expected === "allow") expect(decision).toEqual({ allowed: true, workspaceId: "ws" });
      else expect(decision).toEqual({ allowed: false, code: expected, workspaceId: "ws" });
    },
  );

  it("denies every action on a missing or deleted channel with channel_not_found", () => {
    for (const action of [
      "channel.read",
      "channel.join",
      "channel.add_member",
      "channel.leave",
    ] as const)
      expect(decide(action, { channel: null, isChannelMember: false, role: null })).toEqual({
        allowed: false,
        code: "channel_not_found",
        workspaceId: null,
      });
  });
});
