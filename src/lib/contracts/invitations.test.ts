import { describe, expect, it } from "vitest";
import { AcceptInvitationBody, CreateInvitationBody, Invitation } from "./invitations";

const CHANNEL = "c0000000-0000-4000-8000-000000000003";

describe("CreateInvitationBody", () => {
  it("AC-28 · takes an email (trimmed, lowercased) and a member role", () => {
    expect(CreateInvitationBody.parse({ email: " New@Acme.test ", role: "member" })).toEqual({
      email: "new@acme.test",
      role: "member",
    });
  });

  it("AC-28 · rejects an invalid email, another role and unknown fields", () => {
    expect(CreateInvitationBody.safeParse({ email: "new", role: "member" }).success).toBe(false);
    expect(CreateInvitationBody.safeParse({ email: "a@b.test", role: "admin" }).success).toBe(
      false,
    );
    expect(
      CreateInvitationBody.safeParse({ email: "a@b.test", role: "member", note: "hi" }).success,
    ).toBe(false);
  });

  it("AC-29 · a guest names at least one channel, reported on channelIds", () => {
    for (const body of [
      { email: "g@b.test", role: "guest" },
      { email: "g@b.test", role: "guest", channelIds: [] },
    ]) {
      const result = CreateInvitationBody.safeParse(body);
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((i) => i.path.join("."))).toContain("channelIds");
    }
    expect(
      CreateInvitationBody.safeParse({ email: "g@b.test", role: "guest", channelIds: [CHANNEL] })
        .success,
    ).toBe(true);
    expect(
      CreateInvitationBody.safeParse({ email: "g@b.test", role: "guest", channelIds: ["x"] })
        .success,
    ).toBe(false);
  });
});

describe("Invitation", () => {
  it("AC-28 · carries no token or hash", () => {
    const parsed = Invitation.parse({
      id: "f0000000-0000-4000-8000-000000000001",
      workspaceId: "b0000000-0000-4000-8000-000000000001",
      email: "new@acme.test",
      role: "member",
      status: "pending",
      channelIds: [],
      invitedBy: "a0000000-0000-4000-8000-000000000001",
      expiresAt: "2026-12-03T07:00:00+00:00",
      createdAt: "2026-11-26T07:00:00+00:00",
      tokenHash: "\\x00",
    });
    expect(parsed).not.toHaveProperty("tokenHash");
  });
});

describe("AcceptInvitationBody", () => {
  it("AC-38 · takes a token, and a display name and password for a new account", () => {
    expect(AcceptInvitationBody.parse({ token: "t" })).toEqual({ token: "t" });
    expect(
      AcceptInvitationBody.parse({ token: "t", displayName: "  Ann ", password: "secret" }),
    ).toEqual({ token: "t", displayName: "Ann", password: "secret" });
    expect(AcceptInvitationBody.safeParse({}).success).toBe(false);
    expect(
      AcceptInvitationBody.safeParse({ token: "t", displayName: "n".repeat(81) }).success,
    ).toBe(false);
    expect(AcceptInvitationBody.safeParse({ token: "t", role: "admin" }).success).toBe(false);
  });
});
