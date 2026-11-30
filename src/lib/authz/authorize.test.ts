import { describe, expect, it } from "vitest";
import {
  type Action,
  canReadChannel,
  decide,
  decideCreateChannel,
  decideMessage,
  decideInvitation,
  decideJoinRequest,
  decideMention,
  decideReaction,
  decideWorkspace,
} from "./authorize";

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
  // Set the topic: AC-11 (guests refused until Q-S3-2 is answered)
  ["channel.update_topic", "public", "member", true, "allow"],
  ["channel.update_topic", "private", "admin", true, "allow"],
  ["channel.update_topic", "private", "member", false, "not_a_member"],
  ["channel.update_topic", "private", "admin", false, "not_a_member"],
  ["channel.update_topic", "private", "guest", true, "forbidden_role"],
  ["channel.update_topic", "public", "guest", false, "channel_not_found"],
  ["channel.update_topic", "private", null, false, "channel_not_found"],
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

// AC-18 · edit and delete are the author's only; a caller who can't read the channel may not
// learn the message exists (AC-37). Mirrors edit_message / delete_message (ADR-0004 layer 3).
describe("decideMessage · message.edit and message.delete", () => {
  const PRIYA = "priya";
  const VIKRAM = "vikram";
  const own = { authorId: PRIYA, deleted: false };

  for (const action of ["message.edit", "message.delete"] as const) {
    it(`AC-18 · allows the author to ${action.split(".")[1]} their own message`, () => {
      expect(
        decideMessage(action, PRIYA, { message: own, canReadChannel: true, workspaceId: "ws" }),
      ).toEqual({ allowed: true, workspaceId: "ws" });
    });

    it(`AC-18 · denies another member who can read the channel with forbidden_role (${action})`, () => {
      expect(
        decideMessage(action, VIKRAM, { message: own, canReadChannel: true, workspaceId: "ws" }),
      ).toEqual({ allowed: false, code: "forbidden_role", workspaceId: "ws" });
    });

    it(`AC-18 · answers message_not_found when the caller can't read the channel (${action})`, () => {
      for (const actor of [PRIYA, VIKRAM])
        expect(
          decideMessage(action, actor, { message: own, canReadChannel: false, workspaceId: "ws" }),
        ).toEqual({ allowed: false, code: "message_not_found", workspaceId: "ws" });
    });

    it(`AC-18 · answers message_not_found for a missing or deleted message (${action})`, () => {
      expect(
        decideMessage(action, PRIYA, { message: null, canReadChannel: false, workspaceId: null }),
      ).toEqual({ allowed: false, code: "message_not_found", workspaceId: null });
      expect(
        decideMessage(action, PRIYA, {
          message: { authorId: PRIYA, deleted: true },
          canReadChannel: true,
          workspaceId: "ws",
        }),
      ).toEqual({ allowed: false, code: "message_not_found", workspaceId: "ws" });
    });
  }
});

describe("canReadChannel", () => {
  const facts = (visibility: Visibility, role: Role, isChannelMember: boolean) => ({
    channel: { workspaceId: "ws", visibility },
    isChannelMember,
    role,
  });

  it.each([
    ["public", "member", false, true],
    ["public", "admin", false, true],
    ["public", "guest", false, false],
    ["public", null, false, false],
    ["private", "member", false, false],
    ["private", "admin", false, false],
    ["private", "guest", true, true],
    ["private", "member", true, true],
  ] as [Visibility, Role, boolean, boolean][])(
    "%s channel as %s (in channel: %s) → %s",
    (visibility, role, isChannelMember, expected) => {
      expect(canReadChannel(facts(visibility, role, isChannelMember))).toBe(expected);
    },
  );

  it("is false for a missing or deleted channel", () => {
    expect(canReadChannel({ channel: null, isChannelMember: false, role: null })).toBe(false);
  });
});

// AC-05 · PRD §2.2 "Create a channel": members and admins; guests can't (Q1); outsiders can't.
describe("decideCreateChannel", () => {
  it("AC-05 · allows members and admins", () => {
    for (const role of ["member", "admin"] as const)
      expect(decideCreateChannel("ws", role)).toEqual({ allowed: true, workspaceId: "ws" });
  });

  it("AC-05 · denies a guest with forbidden_role, audited against the workspace", () => {
    expect(decideCreateChannel("ws", "guest")).toEqual({
      allowed: false,
      code: "forbidden_role",
      workspaceId: "ws",
    });
  });

  it("AC-05 · denies an outsider with forbidden_role and no workspace to audit against", () => {
    expect(decideCreateChannel("ws", null)).toEqual({
      allowed: false,
      code: "forbidden_role",
      workspaceId: null,
    });
  });
});

// PRD §2.2 has no workspace rows; api.md §3.2 sets who may call each workspace endpoint.
describe("decideWorkspace", () => {
  it("AC-39 · workspace.create is allowed for any signed-in user, with or without a workspace", () => {
    for (const role of ["member", "admin", "guest", null] as const)
      expect(decideWorkspace("workspace.create", role)).toEqual({ allowed: true });
  });

  it("AC-03 · workspace.open is allowed for any member of the workspace", () => {
    for (const role of ["member", "admin", "guest"] as const)
      expect(decideWorkspace("workspace.open", role)).toEqual({ allowed: true });
  });

  it("AC-03 · workspace.open denies an outsider with workspace_not_found", () => {
    expect(decideWorkspace("workspace.open", null)).toEqual({
      allowed: false,
      code: "workspace_not_found",
    });
  });
});

// PRD §2.2 "Invite people to the workspace": admins only (RULE-2).
describe("decideInvitation", () => {
  it("AC-28 · allows an admin to create and resend", () => {
    for (const action of ["invitation.create", "invitation.resend"] as const)
      expect(decideInvitation(action, "ws", "admin")).toEqual({ allowed: true, workspaceId: "ws" });
  });

  it("AC-28 · denies members and guests with forbidden_role, against the workspace (audited)", () => {
    for (const action of ["invitation.create", "invitation.resend"] as const)
      for (const role of ["member", "guest"] as const)
        expect(decideInvitation(action, "ws", role)).toEqual({
          allowed: false,
          code: "forbidden_role",
          workspaceId: "ws",
        });
  });

  it("AC-28 · denies an outsider with no workspace to audit against", () => {
    expect(decideInvitation("invitation.create", "ws", null)).toEqual({
      allowed: false,
      code: "forbidden_role",
      workspaceId: null,
    });
  });

  it("AC-30 · resending an invitation an outsider can't see is invitation_not_found", () => {
    expect(decideInvitation("invitation.resend", "ws", null)).toEqual({
      allowed: false,
      code: "invitation_not_found",
      workspaceId: null,
    });
  });
});

describe("decideMention · mention.seen", () => {
  it("AC-23 · allows any signed-in user (mark_mentions_seen scopes to their own rows)", () => {
    expect(decideMention("mention.seen", "a0000000-0000-4000-8000-000000000002")).toEqual({
      allowed: true,
    });
  });

  it("AC-23 · denies without an actor", () => {
    expect(decideMention("mention.seen", null)).toEqual({
      allowed: false,
      code: "unauthenticated",
    });
  });
});

// Slice 6 · POST /api/channels/:id/read (AC-27). Mirrors mark_read: channel members only.
describe("decide · channel.mark_read", () => {
  it("authorize() · channel.mark_read allows channel members only", () => {
    for (const visibility of ["public", "private"] as const) {
      const channel = { workspaceId: "ws", visibility };
      for (const role of ["member", "admin", "guest"] as const)
        expect(decide("channel.mark_read", { channel, isChannelMember: true, role })).toEqual({
          allowed: true,
          workspaceId: "ws",
        });
      for (const role of ["member", "admin"] as const)
        expect(decide("channel.mark_read", { channel, isChannelMember: false, role })).toEqual({
          allowed: false,
          code: "not_a_member",
          workspaceId: "ws",
        });
      for (const role of ["guest", null] as const)
        expect(
          decide("channel.mark_read", { channel, isChannelMember: false, role }),
        ).toMatchObject({ allowed: false, code: "channel_not_found" });
    }
    expect(
      decide("channel.mark_read", { channel: null, isChannelMember: false, role: "admin" }),
    ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });
});

// Slice 7 · join requests (PRD §2.2 "Open a private channel by link" and "Approve or decline a join
// request"; ADR-0010; docs/plans/slice-7.md Q-S7-2, Q-S7-12, Q-S7-14). Mirrors request_join and
// decide_join_request.
describe("decide · channel.request_join", () => {
  const priv = { workspaceId: "ws", visibility: "private" as const };
  const pub = { workspaceId: "ws", visibility: "public" as const };

  it("AC-32 · allows a workspace member or admin who isn't in a private channel", () => {
    for (const role of ["member", "admin"] as const)
      expect(
        decide("channel.request_join", { channel: priv, isChannelMember: false, role }),
      ).toEqual({ allowed: true, workspaceId: "ws" });
  });

  it("AC-32 · denies a channel member with already_member", () => {
    for (const role of ["member", "admin", "guest"] as const)
      expect(
        decide("channel.request_join", { channel: priv, isChannelMember: true, role }),
      ).toEqual({ allowed: false, code: "already_member", workspaceId: "ws" });
  });

  it("AC-32 · hides the channel from a guest or an outsider (channel_not_found, Q-S7-2)", () => {
    for (const role of ["guest", null] as const)
      expect(
        decide("channel.request_join", { channel: priv, isChannelMember: false, role }),
      ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });

  it("AC-32 · denies a public channel with forbidden_role: join it instead (Q-S7-12)", () => {
    expect(
      decide("channel.request_join", { channel: pub, isChannelMember: false, role: "member" }),
    ).toEqual({ allowed: false, code: "forbidden_role", workspaceId: "ws" });
  });
});

describe("decideJoinRequest · join_request.approve and join_request.decline", () => {
  const request = { workspaceId: "ws", status: "pending" as const, expired: false };
  const actions = ["join_request.approve", "join_request.decline"] as const;

  it("AC-33 · allows any channel member who isn't a guest", () => {
    for (const action of actions)
      for (const role of ["member", "admin"] as const)
        expect(decideJoinRequest(action, { request, isChannelMember: true, role })).toEqual({
          allowed: true,
          workspaceId: "ws",
        });
  });

  it("AC-33 · denies a workspace member outside the channel with not_a_member, audited", () => {
    for (const action of actions)
      for (const role of ["member", "admin"] as const)
        expect(decideJoinRequest(action, { request, isChannelMember: false, role })).toEqual({
          allowed: false,
          code: "not_a_member",
          workspaceId: "ws",
        });
  });

  it("AC-33 · denies a guest in the channel with forbidden_role (PRD §2.2, Q-S7-14)", () => {
    for (const action of actions)
      expect(decideJoinRequest(action, { request, isChannelMember: true, role: "guest" })).toEqual({
        allowed: false,
        code: "forbidden_role",
        workspaceId: "ws",
      });
  });

  it("AC-33 · a guest outside the channel can't learn the request exists", () => {
    expect(
      decideJoinRequest("join_request.approve", { request, isChannelMember: false, role: "guest" }),
    ).toEqual({ allowed: false, code: "join_request_not_found", workspaceId: "ws" });
  });

  it("AC-33 · an outsider or a missing request gets join_request_not_found, not audited", () => {
    expect(
      decideJoinRequest("join_request.approve", { request, isChannelMember: false, role: null }),
    ).toEqual({ allowed: false, code: "join_request_not_found", workspaceId: null });
    expect(
      decideJoinRequest("join_request.decline", {
        request: null,
        isChannelMember: false,
        role: null,
      }),
    ).toEqual({ allowed: false, code: "join_request_not_found", workspaceId: null });
  });

  it("AC-33 · an already decided request gets join_request_not_found", () => {
    for (const status of ["approved", "declined", "cancelled"] as const)
      expect(
        decideJoinRequest("join_request.approve", {
          request: { ...request, status },
          isChannelMember: true,
          role: "member",
        }),
      ).toEqual({ allowed: false, code: "join_request_not_found", workspaceId: "ws" });
  });

  it("AC-34 · a request past expires_at, or stored as expired, gets join_request_expired", () => {
    for (const r of [
      { ...request, expired: true },
      { ...request, status: "expired" as const },
    ])
      expect(
        decideJoinRequest("join_request.decline", {
          request: r,
          isChannelMember: true,
          role: "member",
        }),
      ).toEqual({ allowed: false, code: "join_request_expired", workspaceId: "ws" });
  });
});

// AC-46 · PRD §2.2: anyone who can post where a message is may react (docs/plans/slice-8.md Q-S8-2).
describe("decideReaction", () => {
  const facts = (overrides: Partial<Parameters<typeof decideReaction>[1]> = {}) => ({
    message: { deleted: false },
    workspaceId: "ws",
    role: "member" as const,
    canReadChannel: true,
    isChannelMember: true,
    ...overrides,
  });

  it("AC-46 · allows a channel member to add and to remove, whatever their role", () => {
    for (const action of ["reaction.add", "reaction.remove"] as const)
      for (const role of ["member", "admin", "guest"] as const)
        expect(decideReaction(action, facts({ role }))).toEqual({
          allowed: true,
          workspaceId: "ws",
        });
  });

  it("AC-46 · denies a reader who isn't a member with not_a_member, against the workspace", () => {
    for (const role of ["member", "admin"] as const)
      expect(decideReaction("reaction.add", facts({ role, isChannelMember: false }))).toEqual({
        allowed: false,
        code: "not_a_member",
        workspaceId: "ws",
      });
  });

  it("AC-46 · hides the message from someone who can't read its channel (AC-37)", () => {
    expect(
      decideReaction("reaction.add", facts({ canReadChannel: false, isChannelMember: false })),
    ).toEqual({ allowed: false, code: "message_not_found", workspaceId: "ws" });
    expect(
      decideReaction(
        "reaction.remove",
        facts({ role: "guest", canReadChannel: false, isChannelMember: false }),
      ),
    ).toMatchObject({ allowed: false, code: "message_not_found" });
  });

  it("AC-46 · an outsider to the workspace gets message_not_found and no workspace to audit", () => {
    expect(
      decideReaction(
        "reaction.add",
        facts({ role: null, canReadChannel: false, isChannelMember: false }),
      ),
    ).toEqual({ allowed: false, code: "message_not_found", workspaceId: null });
  });

  it("AC-46 · a missing or deleted message is message_not_found", () => {
    expect(decideReaction("reaction.add", facts({ message: null, workspaceId: null }))).toEqual({
      allowed: false,
      code: "message_not_found",
      workspaceId: null,
    });
    expect(decideReaction("reaction.add", facts({ message: { deleted: true } }))).toMatchObject({
      allowed: false,
      code: "message_not_found",
    });
  });
});
