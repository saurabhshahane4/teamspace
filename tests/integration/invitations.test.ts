import { beforeAll, describe, expect, it } from "vitest";
import { POST as acceptInvitation } from "@/app/api/invitations/accept/route";
import { POST as resendInvitation } from "@/app/api/invitations/[id]/resend/route";
import { GET as lookupInvitation } from "@/app/api/invitations/lookup/route";
import { POST as signIn } from "@/app/api/auth/sign-in/route";
import { POST as createInvitation } from "@/app/api/workspaces/[wsId]/invitations/route";
import { createServiceClient } from "@/lib/supabase/service";
import { messagesTo } from "./support/mail";
import { ACME, APP_URL, params, post, send, sessionCookies, sessionFor } from "./support/http";
import { createTestUser, unknownEmail } from "./support/users";

// docs/api.md §3.6, ADR-0009 · AC-09, AC-28, AC-29, AC-30, AC-38. Every invitee has a random
// email, so the seed users never change; emails are read from the mail catcher by recipient.
const db = createServiceClient(); // test-only: checking rows, moving expires_at into the past
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";

let arjun: string[];
beforeAll(async () => {
  arjun = await sessionFor("arjun@acme.test");
});

function invite(cookies: string[], body: unknown, wsId = ACME) {
  return createInvitation(
    post(`/api/workspaces/${wsId}/invitations`, body, { cookies }),
    params({ wsId }),
  );
}

function resend(cookies: string[], id: string) {
  return resendInvitation(
    post(`/api/invitations/${id}/resend`, undefined, { cookies }),
    params({ id }),
  );
}

function lookup(token: string) {
  return lookupInvitation(
    send("GET", `/api/invitations/lookup?token=${encodeURIComponent(token)}`),
  );
}

function accept(body: unknown, cookies: string[] = []) {
  return acceptInvitation(post("/api/invitations/accept", body, { cookies }));
}

/** The token from the newest invitation email to `email` (`min` emails expected so far). */
async function tokenFor(email: string, min = 1) {
  const mail = await messagesTo(email, { min });
  expect(mail.length).toBeGreaterThanOrEqual(min);
  const tokens = mail
    .map((m) => m.text.match(/\/invite\/([A-Za-z0-9_-]{43})\b/)?.[1])
    .filter((t): t is string => Boolean(t));
  return { tokens, latest: tokens[0] };
}

async function usersWithEmail(email: string) {
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.filter((u) => u.email?.toLowerCase() === email);
}

async function inviteMember(email: string) {
  const response = await invite(arjun, { email, role: "member" });
  expect(response.status).toBe(201);
  return response.json();
}

describe("POST /api/workspaces/:wsId/invitations", () => {
  it("AC-28 · Arjun invites a member; 201, the email reaches the mail catcher with a /invite/ link", async () => {
    const email = unknownEmail("invitee");

    const response = await invite(arjun, { email: email.toUpperCase(), role: "member" });

    expect(response.status).toBe(201);
    const invitation = await response.json();
    expect(invitation).toMatchObject({
      workspaceId: ACME,
      email,
      role: "member",
      status: "pending",
      channelIds: [],
      emailSent: true,
    });
    expect(invitation).not.toHaveProperty("token");
    expect(invitation).not.toHaveProperty("tokenHash");
    const mail = await messagesTo(email);
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain(`${APP_URL}/invite/`);
    expect(mail[0].text).toContain("Acme");
    const { latest } = await tokenFor(email);
    const found = await lookup(latest);
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({
      workspaceName: "Acme",
      role: "member",
      email,
      accountExists: false,
    });
  });

  it("AC-28 · Priya gets 403 forbidden_role and an audit row", async () => {
    const priya = await sessionFor("priya@acme.test");

    const response = await invite(priya, { email: unknownEmail("nope"), role: "member" });

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    const requestId = response.headers.get("x-request-id")!;
    const { data } = await db.from("audit_event").select("*").eq("request_id", requestId);
    expect(data).toEqual([
      expect.objectContaining({
        workspace_id: ACME,
        action: "invitation.created",
        outcome: "denied",
        reason: "forbidden_role",
      }),
    ]);
  });

  it("AC-28 · inviting an existing member returns 409 already_member", async () => {
    const response = await invite(arjun, { email: "priya@acme.test", role: "member" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("already_member");
  });

  it("AC-29 · a guest invitation without channelIds returns 400 validation_failed with fields.channelIds", async () => {
    for (const body of [
      { email: unknownEmail("guest"), role: "guest" },
      { email: unknownEmail("guest"), role: "guest", channelIds: [] },
    ]) {
      const response = await invite(arjun, body);
      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("validation_failed");
      expect(Object.keys(error.fields)).toContain("channelIds");
    }
  });

  it("AC-29 · a guest invitation stores its channels", async () => {
    const response = await invite(arjun, {
      email: unknownEmail("guest"),
      role: "guest",
      channelIds: [PROJECT_X],
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ role: "guest", channelIds: [PROJECT_X] });
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await invite([], { email: unknownEmail("x"), role: "member" });
    expect(response.status).toBe(401);
  });
});

describe("POST /api/invitations/:id/resend", () => {
  it("AC-30 · resend returns 200 and the old link's lookup returns 404 invitation_not_found", async () => {
    const email = unknownEmail("resent");
    const first = await inviteMember(email);
    const { latest: oldToken } = await tokenFor(email);

    const response = await resend(arjun, first.id);

    expect(response.status).toBe(200);
    const second = await response.json();
    expect(second).toMatchObject({ email, status: "pending", emailSent: true });
    expect(second.id).not.toBe(first.id);
    expect(Date.parse(second.expiresAt)).toBeGreaterThanOrEqual(Date.parse(first.expiresAt));
    const { tokens } = await tokenFor(email, 2);
    const newToken = tokens.find((t) => t !== oldToken)!;
    expect(newToken).toBeDefined();
    const old = await lookup(oldToken);
    expect(old.status).toBe(404);
    expect((await old.json()).error.code).toBe("invitation_not_found");
    expect((await lookup(newToken)).status).toBe(200);
  });

  it("AC-30 · Priya gets 403 forbidden_role", async () => {
    const invitation = await inviteMember(unknownEmail("resend-denied"));
    const priya = await sessionFor("priya@acme.test");
    const response = await resend(priya, invitation.id);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
  });

  it("AC-30 · an unknown invitation returns 404 invitation_not_found", async () => {
    const response = await resend(arjun, "f0000000-0000-4000-8000-00000000dead");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("invitation_not_found");
  });
});

describe("GET /api/invitations/lookup and POST /api/invitations/accept", () => {
  it("AC-30 · lookup and accept of an expired invitation return 410 invitation_expired", async () => {
    const email = unknownEmail("late");
    const invitation = await inviteMember(email);
    const { latest } = await tokenFor(email);
    await db
      .from("invitation")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", invitation.id);

    const found = await lookup(latest);
    expect(found.status).toBe(410);
    expect((await found.json()).error.code).toBe("invitation_expired");
    const accepted = await accept({ token: latest, displayName: "Late", password: "a-long-pass" });
    expect(accepted.status).toBe(410);
    expect((await accepted.json()).error.code).toBe("invitation_expired");
    expect(await usersWithEmail(email)).toEqual([]);
  });

  it("returns 404 invitation_not_found for a malformed or unknown token", async () => {
    for (const token of ["short", "A".repeat(43)]) {
      const response = await lookup(token);
      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe("invitation_not_found");
    }
  });

  it("AC-28 · accept with a new account creates one user, signs them in and redirects to the workspace", async () => {
    const email = unknownEmail("newbie");
    await inviteMember(email);
    const { latest } = await tokenFor(email);

    const response = await accept({
      token: latest,
      displayName: "New Person",
      password: "a-long-password",
    });

    expect(response.status).toBe(200);
    expect((await response.json()).redirectTo).toMatch(new RegExp(`^/w/${ACME}(/|$)`));
    expect(sessionCookies(response).some((c) => /^sb-[^=]+-auth-token(\.\d+)?=/.test(c))).toBe(
      true,
    );
    const users = await usersWithEmail(email);
    expect(users).toHaveLength(1);
    const { data: member } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ACME)
      .eq("user_id", users[0].id)
      .single();
    expect(member?.role).toBe("member");
    const { data: profile } = await db
      .from("profile")
      .select("display_name")
      .eq("id", users[0].id)
      .single();
    expect(profile?.display_name).toBe("New Person");
    const signedIn = await signIn(
      post("/api/auth/sign-in", { email, password: "a-long-password" }),
    );
    expect(signedIn.status).toBe(200);
  });

  it("AC-38 · a used token returns 404 invitation_not_found", async () => {
    const email = unknownEmail("twice");
    await inviteMember(email);
    const { latest } = await tokenFor(email);
    const body = { token: latest, displayName: "Twice", password: "a-long-password" };
    expect((await accept(body)).status).toBe(200);

    const again = await accept(body);
    expect(again.status).toBe(404);
    expect((await again.json()).error.code).toBe("invitation_not_found");
    expect((await lookup(latest)).status).toBe(404);
  });

  it("AC-28 · a new account needs a display name and a password (400 with fields)", async () => {
    const email = unknownEmail("nameless");
    await inviteMember(email);
    const { latest } = await tokenFor(email);

    const response = await accept({ token: latest });

    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("validation_failed");
    expect(Object.keys(error.fields)).toEqual(expect.arrayContaining(["displayName", "password"]));
    expect(await usersWithEmail(email)).toEqual([]);
  });

  it("AC-38 · accept for an existing account while signed out returns 401 and creates no user", async () => {
    const existing = await createTestUser("existing");
    await inviteMember(existing.email);
    const { latest } = await tokenFor(existing.email);
    expect(await (await lookup(latest)).json()).toMatchObject({ accountExists: true });

    const response = await accept({
      token: latest,
      displayName: "Impostor",
      password: "another-password",
    });

    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthenticated");
    expect(await usersWithEmail(existing.email)).toHaveLength(1);
    const { data } = await db
      .from("workspace_member")
      .select("user_id")
      .eq("workspace_id", ACME)
      .eq("user_id", existing.id);
    expect(data).toEqual([]);
  });

  it("AC-38 · accept while signed in as that email adds the membership and no second auth user exists", async () => {
    const existing = await createTestUser("returning");
    await inviteMember(existing.email);
    const { latest } = await tokenFor(existing.email);
    const cookies = sessionCookies(
      await signIn(
        post("/api/auth/sign-in", { email: existing.email, password: existing.password }),
      ),
    );

    const response = await accept({ token: latest }, cookies);

    expect(response.status).toBe(200);
    expect((await response.json()).redirectTo).toMatch(new RegExp(`^/w/${ACME}(/|$)`));
    expect(await usersWithEmail(existing.email)).toHaveLength(1);
    const { data } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ACME)
      .eq("user_id", existing.id)
      .single();
    expect(data?.role).toBe("member");
  });

  it("AC-38 · accept while signed in as a different email returns 403 forbidden_role", async () => {
    const existing = await createTestUser("owner-of-invite");
    await inviteMember(existing.email);
    const { latest } = await tokenFor(existing.email);
    const vikram = await sessionFor("vikram@acme.test");

    const response = await accept({ token: latest }, vikram);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect((await lookup(latest)).status).toBe(200);
  });

  it("AC-09 · an accepted guest's channel list is exactly the invited channels", async () => {
    const email = unknownEmail("guest");
    const created = await invite(arjun, { email, role: "guest", channelIds: [PROJECT_X] });
    expect(created.status).toBe(201);
    const { latest } = await tokenFor(email);

    const response = await accept({
      token: latest,
      displayName: "Guest",
      password: "guest-pass-1",
    });

    expect(response.status).toBe(200);
    expect((await response.json()).redirectTo).toBe(`/w/${ACME}/c/${PROJECT_X}`);
    const [user] = await usersWithEmail(email);
    const { data: channels } = await db
      .from("channel_member")
      .select("channel_id")
      .eq("user_id", user.id);
    expect(channels).toEqual([{ channel_id: PROJECT_X }]);
    const { data: member } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ACME)
      .eq("user_id", user.id)
      .single();
    expect(member?.role).toBe("guest");
  });
});
