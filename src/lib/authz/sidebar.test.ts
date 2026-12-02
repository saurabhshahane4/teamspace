import { describe, expect, it } from "vitest";
import type { ChannelFacts, Decision } from "./authorize";
import { decideSection, decideSidebarConversation } from "./sidebar";

// Slice 17 · authorize() for the sidebar routes (PRD §2.2; AC-84, AC-85, AC-37, AC-45).

const WS = "ws-1";
const codeOf = (decision: Decision) => (decision.allowed ? null : decision.code);
const facts = (
  over: Partial<ChannelFacts> & {
    kind?: "channel" | "dm" | "group_dm";
    visibility?: "public" | "private";
  },
): ChannelFacts => ({
  channel: {
    workspaceId: WS,
    visibility: over.visibility ?? "public",
    kind: over.kind ?? "channel",
  },
  isChannelMember: over.isChannelMember ?? false,
  role: over.role === undefined ? "member" : over.role,
});

describe("decideSidebarConversation (star, Move to…)", () => {
  it("AC-84 c6 · anyone in the conversation may, whatever their role", () => {
    for (const role of ["member", "admin", "guest"] as const)
      expect(decideSidebarConversation(facts({ role, isChannelMember: true })).allowed).toBe(true);
    expect(
      decideSidebarConversation(facts({ kind: "dm", visibility: "private", isChannelMember: true }))
        .allowed,
    ).toBe(true);
  });

  it("AC-84 c6 · a public channel they can read but aren't in gives not_a_member (audited)", () => {
    expect(decideSidebarConversation(facts({}))).toEqual({
      allowed: false,
      code: "not_a_member",
      workspaceId: WS,
    });
  });

  it("AC-37 c2 · a private channel, a guest outside a channel, an admin outside a DM: channel_not_found", () => {
    expect(codeOf(decideSidebarConversation(facts({ visibility: "private", role: "admin" })))).toBe(
      "channel_not_found",
    );
    expect(codeOf(decideSidebarConversation(facts({ role: "guest" })))).toBe("channel_not_found");
    expect(
      codeOf(
        decideSidebarConversation(facts({ kind: "dm", visibility: "private", role: "admin" })),
      ),
    ).toBe("channel_not_found");
  });

  it("AC-37 c2 · an unknown channel or an outsider: channel_not_found, nothing to audit against", () => {
    expect(
      decideSidebarConversation({ channel: null, isChannelMember: false, role: null }),
    ).toEqual({
      allowed: false,
      code: "channel_not_found",
      workspaceId: null,
    });
    expect(decideSidebarConversation(facts({ role: null })).workspaceId).toBeNull();
  });
});

describe("decideSection (rename, delete, collapse a personal section)", () => {
  const member: Decision = { allowed: true, workspaceId: WS };
  const section = { ownerId: "me", workspaceId: WS };

  it("AC-85 c9 · the owner, still in the workspace, may", () => {
    expect(decideSection("me", { section, standing: member })).toEqual(member);
  });

  it("AC-85 c9 · someone else's section looks unknown, audited against a workspace they're in", () => {
    expect(decideSection("other", { section, standing: member })).toEqual({
      allowed: false,
      code: "section_not_found",
      workspaceId: WS,
    });
    expect(
      decideSection("other", {
        section,
        standing: { allowed: false, code: "workspace_not_found", workspaceId: null },
      }),
    ).toEqual({ allowed: false, code: "section_not_found", workspaceId: null });
  });

  it("AC-71 c2 · a deactivated owner is told why", () => {
    expect(
      decideSection("me", {
        section,
        standing: { allowed: false, code: "member_deactivated", workspaceId: WS },
      }),
    ).toEqual({ allowed: false, code: "member_deactivated", workspaceId: WS });
  });

  it("AC-85 c9 · an unknown section", () => {
    expect(codeOf(decideSection("me", { section: null, standing: null }))).toBe(
      "section_not_found",
    );
  });
});
