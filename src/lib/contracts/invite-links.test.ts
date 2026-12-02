import { describe, expect, it } from "vitest";
import {
  CreateInviteLinkBody,
  InviteLink,
  InviteLinkLookup,
  RedeemInviteLinkBody,
  RequestLinkInvitationBody,
} from "./invite-links";

const TOKEN = "A".repeat(43);

describe("CreateInviteLinkBody", () => {
  it("AC-73 c3 · defaults to a guest link for 7 days with no use limit", () => {
    expect(CreateInviteLinkBody.parse({})).toEqual({ role: "guest", expiresInDays: 7 });
  });

  it("AC-73 c3 · takes member, 1 or 30 days, and 1 to 500 uses", () => {
    expect(CreateInviteLinkBody.parse({ role: "member", expiresInDays: 30, maxUses: 500 })).toEqual(
      { role: "member", expiresInDays: 30, maxUses: 500 },
    );
    expect(CreateInviteLinkBody.parse({ expiresInDays: 1, maxUses: 1 }).maxUses).toBe(1);
  });

  it("AC-73 c3 · rejects admin, other expiries, uses outside 1 to 500 and unknown fields", () => {
    for (const body of [
      { role: "admin" },
      { expiresInDays: 3 },
      { maxUses: 0 },
      { maxUses: 501 },
      { maxUses: 2.5 },
      { channelId: "x" },
    ])
      expect(CreateInviteLinkBody.safeParse(body).success).toBe(false);
  });
});

describe("RedeemInviteLinkBody and RequestLinkInvitationBody", () => {
  it("AC-75 · a redeem takes the token only", () => {
    expect(RedeemInviteLinkBody.parse({ token: TOKEN })).toEqual({ token: TOKEN });
    expect(RedeemInviteLinkBody.safeParse({ token: TOKEN, role: "member" }).success).toBe(false);
  });

  it("AC-76 · a request takes the token and an email, trimmed and lowercased", () => {
    expect(RequestLinkInvitationBody.parse({ token: TOKEN, email: " New@Acme.TEST " })).toEqual({
      token: TOKEN,
      email: "new@acme.test",
    });
    expect(RequestLinkInvitationBody.safeParse({ token: TOKEN, email: "nope" }).success).toBe(
      false,
    );
  });
});

describe("InviteLink and InviteLinkLookup", () => {
  it("AC-74 · a link never carries its token or hash", () => {
    const link = InviteLink.parse({
      id: "f0000000-0000-4000-8000-000000000001",
      channelId: "c0000000-0000-4000-8000-000000000002",
      role: "guest",
      createdBy: "a0000000-0000-4000-8000-000000000001",
      createdAt: "2026-12-02T10:00:00Z",
      expiresAt: "2026-12-09T10:00:00Z",
      maxUses: null,
      useCount: 0,
      tokenHash: "\\x00",
    });
    expect(link).not.toHaveProperty("tokenHash");
  });

  it("AC-75 · the lookup is what SCR-18 shows", () => {
    const lookup = {
      workspaceName: "Acme",
      channelName: "finance",
      visibility: "private",
      role: "guest",
      signedIn: false,
      inWorkspace: false,
      inChannel: false,
    } as const;
    expect(InviteLinkLookup.parse(lookup)).toEqual(lookup);
  });
});
