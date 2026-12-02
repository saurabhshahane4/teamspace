import { describe, expect, it } from "vitest";
import { decideInviteLink } from "./invite-links";

// AC-73, AC-74 · who may create or revoke a channel's invite links (PRD §2.2; docs/api.md §3.6a).

const WS = "b0000000-0000-4000-8000-000000000001";
const channel = (kind: "channel" | "dm" | "group_dm" = "channel") => ({ workspaceId: WS, kind });

describe("decideInviteLink", () => {
  it("AC-73 c1 · an admin may create and revoke links", () => {
    for (const action of ["invite_link.create", "invite_link.revoke"] as const)
      expect(decideInviteLink(action, { target: channel(), role: "admin" })).toEqual({
        allowed: true,
        workspaceId: WS,
      });
  });

  it("AC-73 c1 · a member or guest gets forbidden_role, audited against the workspace", () => {
    for (const role of ["member", "guest"] as const)
      expect(decideInviteLink("invite_link.create", { target: channel(), role })).toEqual({
        allowed: false,
        code: "forbidden_role",
        workspaceId: WS,
      });
  });

  it("AC-73 c2 · a direct message or a missing channel is channel_not_found, nothing audited", () => {
    for (const facts of [
      { target: channel("dm"), role: "admin" as const },
      { target: channel("group_dm"), role: "admin" as const },
      { target: null, role: null },
    ])
      expect(decideInviteLink("invite_link.create", facts)).toEqual({
        allowed: false,
        code: "channel_not_found",
        workspaceId: null,
      });
  });

  it("AC-73 c2 · an outsider can't learn the channel or link exists", () => {
    expect(decideInviteLink("invite_link.create", { target: channel(), role: null })).toEqual({
      allowed: false,
      code: "channel_not_found",
      workspaceId: null,
    });
    expect(decideInviteLink("invite_link.revoke", { target: channel(), role: null })).toEqual({
      allowed: false,
      code: "invite_link_not_found",
      workspaceId: null,
    });
    expect(decideInviteLink("invite_link.revoke", { target: null, role: null })).toEqual({
      allowed: false,
      code: "invite_link_not_found",
      workspaceId: null,
    });
  });
});
