import { describe, expect, it } from "vitest";
import {
  type Action,
  canReadChannel,
  decide,
  decideAddParticipants,
  decideStartDm,
  pairKey,
} from "./authorize";

// Slice 9 · authorize() for direct messages (docs/plans/slice-9.md §3.2; ADR-0017; AC-42 to AC-45).
// The pure decisions mirror start_dm, add_dm_participants and the channel functions' DM rules.

const ACTIONS: Action[] = [
  "channel.post",
  "channel.read",
  "channel.join",
  "channel.add_member",
  "channel.leave",
  "channel.update_topic",
  "channel.mark_read",
  "channel.request_join",
];

const dm = (kind: "dm" | "group_dm") => ({
  workspaceId: "ws",
  visibility: "private" as const,
  kind,
});

describe("AC-45 · decide() on a direct message", () => {
  it("AC-45 · hides a DM from everyone who isn't a participant, admins included, for every action", () => {
    for (const kind of ["dm", "group_dm"] as const)
      for (const role of ["member", "admin", "guest", null] as const)
        for (const action of ACTIONS)
          expect(
            decide(action, { channel: dm(kind), isChannelMember: false, role }),
            `${kind} ${role} ${action}`,
          ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });

  it("AC-45 · an admin who isn't a participant gets the denial against the workspace, so it is audited", () => {
    expect(
      decide("channel.join", { channel: dm("dm"), isChannelMember: false, role: "admin" }),
    ).toEqual({ allowed: false, code: "channel_not_found", workspaceId: "ws" });
  });

  it("AC-45 · lets a participant, whatever their role, post, read and mark read", () => {
    for (const role of ["member", "admin", "guest"] as const)
      for (const action of ["channel.post", "channel.read", "channel.mark_read"] as const)
        expect(
          decide(action, { channel: dm("group_dm"), isChannelMember: true, role }),
          `${role} ${action}`,
        ).toEqual({ allowed: true, workspaceId: "ws" });
  });

  it("AC-45 · there is no Join: a participant gets already_member", () => {
    expect(
      decide("channel.join", { channel: dm("dm"), isChannelMember: true, role: "member" }),
    ).toMatchObject({ allowed: false, code: "already_member" });
  });

  it("AC-45 · a DM has no members endpoint, topic or join requests, even for participants", () => {
    for (const action of ["channel.add_member", "channel.update_topic"] as const)
      expect(
        decide(action, { channel: dm("group_dm"), isChannelMember: true, role: "admin" }),
        action,
      ).toMatchObject({ allowed: false, code: "forbidden_role" });
    expect(
      decide("channel.request_join", { channel: dm("dm"), isChannelMember: true, role: "member" }),
    ).toMatchObject({ allowed: false, code: "already_member" });
  });

  it("AC-43 · a participant may leave a group but not a one-to-one", () => {
    expect(
      decide("channel.leave", { channel: dm("group_dm"), isChannelMember: true, role: "member" }),
    ).toEqual({ allowed: true, workspaceId: "ws" });
    expect(
      decide("channel.leave", { channel: dm("dm"), isChannelMember: true, role: "member" }),
    ).toMatchObject({ allowed: false, code: "forbidden_role" });
  });

  it("a channel without a kind is still a channel (the old shape)", () => {
    expect(
      decide("channel.join", {
        channel: { workspaceId: "ws", visibility: "private" },
        isChannelMember: false,
        role: "admin",
      }),
    ).toEqual({ allowed: true, workspaceId: "ws" });
  });
});

describe("AC-45 · canReadChannel() for a direct message", () => {
  it("AC-45 · participants only: never through a public branch or an admin override", () => {
    expect(canReadChannel({ channel: dm("dm"), isChannelMember: true, role: "guest" })).toBe(true);
    for (const role of ["member", "admin"] as const)
      expect(canReadChannel({ channel: dm("dm"), isChannelMember: false, role })).toBe(false);
    // even if a DM were ever marked public, kind alone keeps it closed
    expect(
      canReadChannel({
        channel: { workspaceId: "ws", visibility: "public", kind: "dm" },
        isChannelMember: false,
        role: "admin",
      }),
    ).toBe(false);
  });
});

const person = (id: string, role: "member" | "admin" | "guest" | null = "member") => ({ id, role });
const shared = (...pairs: [string, string][]) => new Set(pairs.map(([a, b]) => pairKey(a, b)));

describe("AC-44 · decideStartDm()", () => {
  const priya = person("priya");
  const base = { workspaceId: "ws", shares: shared() };

  it("AC-42 · lets a member message a member or an admin", () => {
    expect(
      decideStartDm({
        ...base,
        actor: priya,
        targets: [person("vikram"), person("arjun", "admin")],
      }),
    ).toEqual({ allowed: true, workspaceId: "ws" });
  });

  it("AC-44 · lets anyone message a guest they share a channel with, and a guest message them", () => {
    const meera = person("meera", "guest");
    const withShare = shared(["priya", "meera"]);
    expect(
      decideStartDm({ ...base, shares: withShare, actor: priya, targets: [meera] }),
    ).toMatchObject({ allowed: true });
    expect(
      decideStartDm({ ...base, shares: withShare, actor: meera, targets: [priya] }),
    ).toMatchObject({ allowed: true });
  });

  it("AC-44 · answers channel_not_found for a guest who shares no channel, both ways", () => {
    const meera = person("meera", "guest");
    expect(decideStartDm({ ...base, actor: priya, targets: [meera] })).toEqual({
      allowed: false,
      code: "channel_not_found",
      workspaceId: "ws",
    });
    expect(decideStartDm({ ...base, actor: meera, targets: [person("arjun", "admin")] })).toEqual({
      allowed: false,
      code: "channel_not_found",
      workspaceId: "ws",
    });
  });

  it("AC-44 · in a group, every pair that includes a guest must share a channel", () => {
    const meera = person("meera", "guest");
    // Priya shares with Meera but Vikram doesn't
    expect(
      decideStartDm({
        ...base,
        shares: shared(["priya", "meera"]),
        actor: priya,
        targets: [meera, person("vikram")],
      }),
    ).toMatchObject({ allowed: false, code: "channel_not_found" });
    expect(
      decideStartDm({
        ...base,
        shares: shared(["priya", "meera"], ["vikram", "meera"]),
        actor: priya,
        targets: [meera, person("vikram")],
      }),
    ).toMatchObject({ allowed: true });
  });

  it("AC-44 · someone outside the workspace is channel_not_found", () => {
    expect(
      decideStartDm({ ...base, actor: priya, targets: [person("ghost", null)] }),
    ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });

  it("AC-42 · an outsider caller gets workspace_not_found and nothing is audited against it", () => {
    expect(
      decideStartDm({ ...base, actor: person("stranger", null), targets: [person("vikram")] }),
    ).toEqual({ allowed: false, code: "workspace_not_found", workspaceId: null });
  });

  it("AC-43 · refuses nobody, yourself, duplicates and more than 7 others (validation_failed)", () => {
    const many = Array.from({ length: 8 }, (_, n) => person(`p${n}`));
    for (const targets of [[], [priya], [person("vikram"), person("vikram")], many])
      expect(decideStartDm({ ...base, actor: priya, targets })).toMatchObject({
        allowed: false,
        code: "validation_failed",
      });
    expect(decideStartDm({ ...base, actor: priya, targets: many.slice(0, 7) })).toMatchObject({
      allowed: true,
    });
  });
});

describe("AC-43 · decideAddParticipants()", () => {
  const group = {
    channel: { workspaceId: "ws", kind: "group_dm" as const },
    actorIsParticipant: true,
    actorRole: "member" as const,
    participants: [person("priya"), person("vikram"), person("arjun", "admin")],
    additions: [person("e1")],
    shares: shared(),
  };

  it("AC-43 · lets a participant add someone to a group", () => {
    expect(decideAddParticipants(group)).toEqual({ allowed: true, workspaceId: "ws" });
  });

  it("AC-45 · hides the conversation from a non-participant, an admin included", () => {
    for (const actorRole of ["member", "admin", "guest"] as const)
      expect(
        decideAddParticipants({ ...group, actorIsParticipant: false, actorRole }),
        actorRole,
      ).toMatchObject({ allowed: false, code: "channel_not_found" });
  });

  it("AC-45 · refuses an ordinary channel or a missing one with channel_not_found", () => {
    expect(
      decideAddParticipants({ ...group, channel: { workspaceId: "ws", kind: "channel" } }),
    ).toMatchObject({ code: "channel_not_found" });
    expect(decideAddParticipants({ ...group, channel: null })).toMatchObject({
      code: "channel_not_found",
      workspaceId: null,
    });
  });

  it("AC-43 · a one-to-one can't be extended", () => {
    expect(
      decideAddParticipants({
        ...group,
        channel: { workspaceId: "ws", kind: "dm" },
        participants: [person("priya"), person("vikram")],
      }),
    ).toMatchObject({ allowed: false, code: "forbidden_role" });
  });

  it("AC-43 · refuses someone already in, and more than 8 in all", () => {
    expect(decideAddParticipants({ ...group, additions: [person("vikram")] })).toMatchObject({
      code: "already_member",
    });
    const five = Array.from({ length: 5 }, (_, n) => person(`n${n}`));
    expect(decideAddParticipants({ ...group, additions: five })).toMatchObject({ allowed: true });
    const six = Array.from({ length: 6 }, (_, n) => person(`n${n}`));
    expect(decideAddParticipants({ ...group, additions: six })).toMatchObject({
      allowed: false,
      code: "limit_reached",
    });
  });

  it("AC-44 · a new guest must share a channel with everyone already in", () => {
    const meera = person("meera", "guest");
    expect(decideAddParticipants({ ...group, additions: [meera] })).toMatchObject({
      allowed: false,
      code: "channel_not_found",
    });
    expect(
      decideAddParticipants({
        ...group,
        additions: [meera],
        shares: shared(["meera", "priya"], ["meera", "vikram"], ["meera", "arjun"]),
      }),
    ).toMatchObject({ allowed: true });
  });

  it("AC-44 · someone outside the workspace is channel_not_found", () => {
    expect(decideAddParticipants({ ...group, additions: [person("ghost", null)] })).toMatchObject({
      code: "channel_not_found",
    });
  });

  it("AC-43 · refuses an empty or repeated list (validation_failed)", () => {
    expect(decideAddParticipants({ ...group, additions: [] })).toMatchObject({
      code: "validation_failed",
    });
    expect(
      decideAddParticipants({ ...group, additions: [person("e1"), person("e1")] }),
    ).toMatchObject({ code: "validation_failed" });
  });
});
