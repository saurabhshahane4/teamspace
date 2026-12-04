import { beforeAll, describe, expect, it } from "vitest";
import { POST as acceptInvitation } from "@/app/api/invitations/accept/route";
import { POST as createLink } from "@/app/api/channels/[id]/invite-links/route";
import { POST as revokeLink } from "@/app/api/invite-links/[id]/revoke/route";
import { GET as lookupLink } from "@/app/api/invite-links/lookup/route";
import { POST as redeemLink } from "@/app/api/invite-links/redeem/route";
import { POST as requestInvitation } from "@/app/api/invite-links/request/route";
import { POST as signUpLink } from "@/app/api/invite-links/sign-up/route";
import { createServiceClient } from "@/lib/supabase/service";
import { messagesTo } from "./support/mail";
import { APP_URL, params, post, send, sessionFor } from "./support/http";
import { createTestUser, unknownEmail } from "./support/users";
import { addChannel, addPerson, makeWorkspace, type Person } from "./support/workspace";

// docs/api.md §3.6a, ADR-0022 · AC-73 to AC-77. Everything happens in a workspace made for this
// file, so the seed's memberships never change. Emails are read from the mail catcher.
const db = createServiceClient(); // test-only: checking rows, moving expires_at into the past

let ws: string;
let admin: Person;
let member: Person;
let general: string;
let secret: string; // a private channel only the admin is in

beforeAll(async () => {
  ({ ws, admin } = await makeWorkspace("links"));
  member = await addPerson(ws, "links-member", "member");
  general = await addChannel(ws, admin.id, `general-${Date.now()}`, [member.id]);
  const created = await db.rpc("create_channel", {
    p_actor: admin.id,
    p_workspace: ws,
    p_name: `secret-${Date.now()}`,
    p_visibility: "private",
    p_topic: null as unknown as string,
    p_request_id: "test",
  });
  if (created.error) throw created.error;
  secret = (created.data as { channel: { id: string } }).channel.id;
});

function create(cookies: string[], channelId: string, body: unknown = {}) {
  return createLink(
    post(`/api/channels/${channelId}/invite-links`, body, { cookies }),
    params({ id: channelId }),
  );
}

function revoke(cookies: string[], id: string) {
  return revokeLink(post(`/api/invite-links/${id}/revoke`, undefined, { cookies }), params({ id }));
}

function lookup(token: string, cookies: string[] = []) {
  return lookupLink(
    send("GET", `/api/invite-links/lookup?token=${encodeURIComponent(token)}`, undefined, {
      cookies,
    }),
  );
}

function redeem(token: string, cookies: string[]) {
  return redeemLink(post("/api/invite-links/redeem", { token }, { cookies }));
}

function request(token: string, email: string) {
  return requestInvitation(post("/api/invite-links/request", { token, email }));
}

function signUp(token: string, body: Record<string, unknown>) {
  return signUpLink(post("/api/invite-links/sign-up", { token, ...body }));
}

async function userIdFor(email: string) {
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  return data.users.find((u) => u.email === email.toLowerCase())?.id;
}

/** A new link to `channelId`; returns its id and token. */
async function newLink(channelId: string, body: unknown = {}) {
  const response = await create(admin.cookies, channelId, body);
  expect(response.status).toBe(201);
  const { link, url } = await response.json();
  const token = (url as string).match(/\/join\/([A-Za-z0-9_-]{43})$/)![1];
  return { id: link.id as string, token, link, url: url as string };
}

async function inChannel(channelId: string, userId: string) {
  const { data } = await db
    .from("channel_member")
    .select("user_id")
    .eq("channel_id", channelId)
    .eq("user_id", userId);
  return (data ?? []).length === 1;
}

async function codeOf(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

describe("POST /api/channels/:id/invite-links", () => {
  it("AC-73 c1 · an admin creates a link; 201 with the link once and no token or hash in the link", async () => {
    const response = await create(admin.cookies, secret, { role: "member", maxUses: 5 });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.url).toMatch(new RegExp(`^${APP_URL}/join/[A-Za-z0-9_-]{43}$`));
    expect(body.link).toMatchObject({ channelId: secret, role: "member", maxUses: 5, useCount: 0 });
    expect(JSON.stringify(body.link)).not.toMatch(/token|hash/i);
  });

  it("AC-73 c1 · a member gets 403 forbidden_role and an invite_link.denied audit row", async () => {
    const response = await create(member.cookies, general);

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe("forbidden_role");
    const { data } = await db
      .from("audit_event")
      .select("action, outcome, reason, workspace_id")
      .eq("request_id", response.headers.get("x-request-id")!);
    expect(data).toEqual([
      {
        action: "invite_link.denied",
        outcome: "denied",
        reason: "forbidden_role",
        workspace_id: ws,
      },
    ]);
  });

  it("AC-73 c2 · an outsider gets 404 channel_not_found and nothing is audited", async () => {
    const outsider = await sessionFor("vikram@acme.test");
    const response = await create(outsider, general);
    expect(response.status).toBe(404);
    expect(await codeOf(response)).toBe("channel_not_found");
  });

  it("AC-73 c3 · invalid limits give 400 validation_failed", async () => {
    for (const body of [{ expiresInDays: 3 }, { maxUses: 0 }, { role: "admin" }]) {
      const response = await create(admin.cookies, general, body);
      expect(response.status).toBe(400);
      expect(await codeOf(response)).toBe("validation_failed");
    }
  });

  it("returns 401 unauthenticated without a session", async () => {
    expect((await create([], general)).status).toBe(401);
  });
});

describe("GET /api/invite-links/lookup and POST /api/invite-links/redeem", () => {
  it("AC-75 c1 · signed out, the lookup shows the workspace, channel and role", async () => {
    const { token } = await newLink(secret);

    const response = await lookup(token);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      workspaceName: "links workspace",
      visibility: "private",
      role: "guest",
      signedIn: false,
      inWorkspace: false,
      inChannel: false,
    });
  });

  it("AC-75 c1 · a member redeems a private channel's link and is sent to it; no join request", async () => {
    const { token } = await newLink(secret);
    expect(await (await lookup(token, member.cookies)).json()).toMatchObject({
      signedIn: true,
      inWorkspace: true,
      inChannel: false,
    });

    const response = await redeem(token, member.cookies);

    expect(response.status).toBe(200);
    expect((await response.json()).redirectTo).toBe(`/w/${ws}/c/${secret}`);
    expect(await inChannel(secret, member.id)).toBe(true);
    const { data: requests } = await db
      .from("join_request")
      .select("id")
      .eq("channel_id", secret)
      .eq("requester_id", member.id);
    expect(requests).toEqual([]);
  });

  it("AC-75 c2 · redeeming again while in the channel answers the same and uses nothing", async () => {
    const { id, token } = await newLink(general);
    const response = await redeem(token, member.cookies);
    expect(response.status).toBe(200);
    const { data } = await db.from("channel_invite_link").select("use_count").eq("id", id).single();
    expect(data?.use_count).toBe(0);
  });

  it("AC-76 c1 · a signed-in outsider joins the workspace with the link's role, and the channel", async () => {
    const { token } = await newLink(general, { role: "guest" });
    const outsider = await createTestUser("links-outsider");
    const cookies = await sessionFor(outsider.email);

    const response = await redeem(token, cookies);

    expect(response.status).toBe(200);
    const { data } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ws)
      .eq("user_id", outsider.id)
      .single();
    expect(data?.role).toBe("guest");
    expect(await inChannel(general, outsider.id)).toBe(true);
  });

  it("AC-77 c2 · with one use left, two people redeeming at once let exactly one in", async () => {
    const { id, token } = await newLink(general, { maxUses: 1 });
    const [a, b] = await Promise.all([
      createTestUser("links-race-a"),
      createTestUser("links-race-b"),
    ]);
    const [ca, cb] = [await sessionFor(a.email), await sessionFor(b.email)];

    const results = await Promise.all([redeem(token, ca), redeem(token, cb)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    const { data } = await db.from("channel_invite_link").select("use_count").eq("id", id).single();
    expect(data?.use_count).toBe(1);
    const joined = [await inChannel(general, a.id), await inChannel(general, b.id)];
    expect(joined.filter(Boolean)).toHaveLength(1);
  });

  it("AC-77 c1 · expired and used-up links give 410; revoked and unknown give 404; no names", async () => {
    const expired = await newLink(general);
    await db
      .from("channel_invite_link")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", expired.id);
    const revoked = await newLink(general);
    expect((await revoke(admin.cookies, revoked.id)).status).toBe(204);

    for (const [token, status, code] of [
      [expired.token, 410, "invite_link_expired"],
      [revoked.token, 404, "invite_link_not_found"],
      ["A".repeat(43), 404, "invite_link_not_found"],
      ["short", 404, "invite_link_not_found"],
    ] as const) {
      const found = await lookup(token);
      expect(found.status).toBe(status);
      const body = await found.text();
      expect(JSON.parse(body).error.code).toBe(code);
      expect(body).not.toContain("links workspace");
      const used = await redeem(token, member.cookies);
      expect(used.status).toBe(status);
    }
  });

  it("AC-77 c3 · a deactivated person gets 403 member_deactivated", async () => {
    const leaver = await addPerson(ws, "links-leaver", "member");
    const { token } = await newLink(general);
    const off = await db.rpc("set_member_status", {
      p_actor: admin.id,
      p_workspace: ws,
      p_user: leaver.id,
      p_active: false,
      p_request_id: "test",
    });
    expect(off.error).toBeNull();

    const response = await redeem(token, leaver.cookies);

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe("member_deactivated");
  });

  it("returns 401 for a signed-out redeem", async () => {
    const { token } = await newLink(general);
    expect((await redeem(token, [])).status).toBe(401);
  });
});

describe("POST /api/invite-links/request and accepting the invitation", () => {
  it("AC-76 c2 · a newcomer is emailed an invitation; accepting opens the channel and counts a use", async () => {
    const { id, token } = await newLink(secret, { role: "member" });
    const email = unknownEmail("links-newcomer");

    const response = await request(token, email.toUpperCase());

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true });
    const mail = await messagesTo(email);
    expect(mail).toHaveLength(1);
    const invitationToken = mail[0].text.match(/\/invite\/([A-Za-z0-9_-]{43})\b/)![1];

    const accepted = await acceptInvitation(
      post("/api/invitations/accept", {
        token: invitationToken,
        displayName: "Newcomer",
        password: "a-long-password",
      }),
    );

    expect(accepted.status).toBe(200);
    expect((await accepted.json()).redirectTo).toBe(`/w/${ws}/c/${secret}`);
    const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 });
    const user = users.users.find((u) => u.email === email)!;
    const { data: role } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ws)
      .eq("user_id", user.id)
      .single();
    expect(role?.role).toBe("member");
    expect(await inChannel(secret, user.id)).toBe(true);
    const { data: link } = await db
      .from("channel_invite_link")
      .select("use_count")
      .eq("id", id)
      .single();
    expect(link?.use_count).toBe(1);
  });

  it("AC-76 c2 · a member's email gets the same 202 and no email", async () => {
    const { token } = await newLink(general);

    const response = await request(token, member.email);

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true });
    expect(await messagesTo(member.email, { timeoutMs: 1_000 })).toEqual([]);
  });

  it("AC-76 c2 · an invalid email gives 400 with fields.email; a bad link gives 404", async () => {
    const { token } = await newLink(general);
    const invalid = await request(token, "not-an-email");
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.fields).toHaveProperty("email");
    const unknown = await request("A".repeat(43), unknownEmail("links-x"));
    expect(unknown.status).toBe(404);
    expect(await codeOf(unknown)).toBe("invite_link_not_found");
  });

  it("AC-74 c2 · revoking a link revokes the invitation it sent; accepting then gives 404", async () => {
    const { id, token } = await newLink(general);
    const email = unknownEmail("links-revoked");
    expect((await request(token, email)).status).toBe(202);
    const mail = await messagesTo(email);
    const invitationToken = mail[0].text.match(/\/invite\/([A-Za-z0-9_-]{43})\b/)![1];

    expect((await revoke(admin.cookies, id)).status).toBe(204);
    const accepted = await acceptInvitation(
      post("/api/invitations/accept", {
        token: invitationToken,
        displayName: "Too Late",
        password: "a-long-password",
      }),
    );

    expect(accepted.status).toBe(404);
    expect(await codeOf(accepted)).toBe("invitation_not_found");
  });
});

describe("POST /api/invite-links/:id/revoke", () => {
  it("AC-74 c2 · a member gets 403 forbidden_role; an unknown link 404", async () => {
    const { id } = await newLink(general);
    const denied = await revoke(member.cookies, id);
    expect(denied.status).toBe(403);
    expect(await codeOf(denied)).toBe("forbidden_role");
    const unknown = await revoke(admin.cookies, "f0000000-0000-4000-8000-00000000dead");
    expect(unknown.status).toBe(404);
    expect(await codeOf(unknown)).toBe("invite_link_not_found");
  });

  it("AC-74 c2 · revoking twice is 204 both times", async () => {
    const { id } = await newLink(general);
    expect((await revoke(admin.cookies, id)).status).toBe(204);
    expect((await revoke(admin.cookies, id)).status).toBe(204);
  });
});

describe("POST /api/invite-links/sign-up (ADR-0031)", () => {
  it("AC-76 c5 · a newcomer signs up on the link and is in the channel with the link's role, one use, no email", async () => {
    const { id, token } = await newLink(secret, { role: "member" });
    const email = unknownEmail("links-signup");

    const response = await signUp(token, {
      displayName: "Sign-up Newcomer",
      email: email.toUpperCase(),
      password: "a-long-password",
    });

    expect(response.status).toBe(201);
    expect((await response.json()).redirectTo).toBe(`/w/${ws}/c/${secret}`);
    const userId = await userIdFor(email);
    expect(userId).toBeDefined();
    const { data: role } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ws)
      .eq("user_id", userId!)
      .single();
    expect(role?.role).toBe("member");
    expect(await inChannel(secret, userId!)).toBe(true);
    const { data: profile } = await db
      .from("profile")
      .select("display_name")
      .eq("id", userId!)
      .single();
    expect(profile?.display_name).toBe("Sign-up Newcomer");
    const { data: link } = await db
      .from("channel_invite_link")
      .select("use_count")
      .eq("id", id)
      .single();
    expect(link?.use_count).toBe(1);
    expect(await messagesTo(email, { timeoutMs: 1_000 })).toEqual([]);
  });

  it("AC-76 c5 · a guest link makes a guest who is only in that channel", async () => {
    const { token } = await newLink(secret);
    const email = unknownEmail("links-signup-guest");

    const response = await signUp(token, {
      displayName: "Guest",
      email,
      password: "a-long-password",
    });

    expect(response.status).toBe(201);
    const userId = (await userIdFor(email))!;
    const { data: role } = await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ws)
      .eq("user_id", userId)
      .single();
    expect(role?.role).toBe("guest");
    expect(await inChannel(secret, userId)).toBe(true);
    expect(await inChannel(general, userId)).toBe(false);
  });

  it("AC-76 c5 · an email that already has an account gets 409 account_exists and joins nothing", async () => {
    const { id, token } = await newLink(secret);

    const response = await signUp(token, {
      displayName: "Imposter",
      email: member.email,
      password: "a-long-password",
    });

    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe("account_exists");
    const { data: link } = await db
      .from("channel_invite_link")
      .select("use_count")
      .eq("id", id)
      .single();
    expect(link?.use_count).toBe(0);
  });

  it("AC-76 c5 · missing fields give 400 with each field named", async () => {
    const { token } = await newLink(general);

    const response = await signUp(token, { displayName: "", email: "not-an-email", password: "" });

    expect(response.status).toBe(400);
    const fields = (await response.json()).error.fields;
    expect(fields).toHaveProperty("displayName");
    expect(fields).toHaveProperty("email");
    expect(fields).toHaveProperty("password");
  });

  it("AC-77 c5 · an unknown or used-up link creates no account", async () => {
    const unknownAddress = unknownEmail("links-signup-bad");
    const unknown = await signUp("A".repeat(43), {
      displayName: "Nobody",
      email: unknownAddress,
      password: "a-long-password",
    });
    expect(unknown.status).toBe(404);
    expect(await codeOf(unknown)).toBe("invite_link_not_found");
    expect(await userIdFor(unknownAddress)).toBeUndefined();

    const { token } = await newLink(general, { maxUses: 1 });
    const first = await signUp(token, {
      displayName: "First",
      email: unknownEmail("links-signup-first"),
      password: "a-long-password",
    });
    expect(first.status).toBe(201);
    const lateAddress = unknownEmail("links-signup-late");
    const late = await signUp(token, {
      displayName: "Late",
      email: lateAddress,
      password: "a-long-password",
    });
    expect(late.status).toBe(410);
    expect(await codeOf(late)).toBe("invite_link_expired");
    expect(await userIdFor(lateAddress)).toBeUndefined();
  });
});
