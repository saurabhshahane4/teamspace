import { describe, expect, it } from "vitest";
import { decideWorkspaceAdmin, decideWorkspaceMember } from "./workspace-admin";

// AC-70, AC-71 · who may rename a workspace and manage its people (PRD §2.2; docs/api.md §3.2).

const WS = "b0000000-0000-4000-8000-000000000001";
const standing = (role: "admin" | "member" | "guest" | null, deactivated = false) => ({
  role,
  deactivated,
});

describe("decideWorkspaceAdmin", () => {
  it("AC-71 c1 · an admin is allowed", () => {
    expect(decideWorkspaceAdmin("member.update", WS, standing("admin"))).toEqual({
      allowed: true,
      workspaceId: WS,
    });
  });

  it("AC-71 c1 · a member or guest gets forbidden_role, audited against the workspace", () => {
    for (const role of ["member", "guest"] as const)
      expect(decideWorkspaceAdmin("workspace.rename", WS, standing(role))).toEqual({
        allowed: false,
        code: "forbidden_role",
        workspaceId: WS,
      });
  });

  it("AC-71 c8 · a deactivated person gets member_deactivated, also audited", () => {
    expect(decideWorkspaceAdmin("members.list", WS, standing(null, true))).toEqual({
      allowed: false,
      code: "member_deactivated",
      workspaceId: WS,
    });
  });

  it("AC-70 c4 · an outsider gets workspace_not_found and nothing to audit against", () => {
    expect(decideWorkspaceAdmin("workspace.rename", WS, standing(null))).toEqual({
      allowed: false,
      code: "workspace_not_found",
      workspaceId: null,
    });
  });
});

describe("decideWorkspaceMember", () => {
  it("AC-71 c9 · any live role is allowed; deactivated and outsiders are told apart", () => {
    for (const role of ["admin", "member", "guest"] as const)
      expect(decideWorkspaceMember(WS, standing(role))).toEqual({ allowed: true, workspaceId: WS });
    expect(decideWorkspaceMember(WS, standing(null, true))).toMatchObject({
      code: "member_deactivated",
    });
    expect(decideWorkspaceMember(WS, standing(null))).toMatchObject({
      code: "workspace_not_found",
    });
  });
});
