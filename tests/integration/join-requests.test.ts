import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as getChannel } from "@/app/api/channels/[id]/route";
import { POST as requestJoin } from "@/app/api/channels/[id]/join-requests/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { POST as approveRequest } from "@/app/api/join-requests/[id]/approve/route";
import { POST as declineRequest } from "@/app/api/join-requests/[id]/decline/route";
import { createServiceClient } from "@/lib/supabase/service";
import type { Database } from "@/lib/supabase/database.types";
import { ACME, APP_URL, SEED_PASSWORD, params, post, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 7 PR 3 (docs/plans/slice-7.md) · POST /api/channels/:id/join-requests and
// POST /api/join-requests/:id/approve|decline (docs/api.md §3.4). AC-32, AC-33, AC-34.
// Requests are rate limited per user and a decline blocks for 7 days, so every requester is a
// workspace member made for the test, and every channel is the test's own (plan §2 notes).

const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";
const db = createServiceClient(); // test-only: members, audit rows, moving dates into the past
const channels: string[] = [];
let vikram: string[];
let priya: string[];
let meera: string[];

beforeAll(async () => {
  [vikram, priya, meera] = await Promise.all([
    sessionFor("vikram@acme.test"),
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
  ]);
});

afterAll(async () => {
  // Under the 200-channel cap for the next file.
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

/** A workspace member of Acme made for this test, signed in. */
async function requester(label: string) {
  const user = await createTestUser(label);
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (error) throw error;
  return { id: user.id, email: user.email, cookies: await sessionFor(user.email) };
}

/** A channel of Vikram's, private unless asked otherwise. */
async function ownChannel(visibility: "private" | "public" = "private") {
  const response = await createChannel(
    post(
      `/api/workspaces/${ACME}/channels`,
      { name: `jr-${randomUUID().slice(0, 8)}`, visibility },
      { cookies: vikram },
    ),
    params({ wsId: ACME }),
  );
  expect(response.status).toBe(201);
  const { id } = await response.json();
  channels.push(id);
  return id as string;
}

const ask = (channelId: string, cookies: string[]) =>
  requestJoin(
    post(`/api/channels/${channelId}/join-requests`, undefined, { cookies }),
    params({ id: channelId }),
  );
const approve = (id: string, cookies: string[]) =>
  approveRequest(post(`/api/join-requests/${id}/approve`, undefined, { cookies }), params({ id }));
const decline = (id: string, cookies: string[]) =>
  declineRequest(post(`/api/join-requests/${id}/decline`, undefined, { cookies }), params({ id }));

function view(channelId: string, cookies: string[]) {
  const request = new NextRequest(new URL(`/api/channels/${channelId}`, APP_URL), {
    headers: { cookie: cookies.join("; ") },
  });
  return getChannel(request, params({ id: channelId }));
}

async function auditRows(response: Response) {
  const requestId = response.headers.get("x-request-id")!;
  const { data, error } = await db.from("audit_event").select("*").eq("request_id", requestId);
  if (error) throw error;
  return data;
}

/** Asks to join and returns the new request's id. */
async function pending(channelId: string, cookies: string[]) {
  const response = await ask(channelId, cookies);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

describe("POST /api/channels/:id/join-requests", () => {
  it("AC-32 · a member's request returns 201 JoinRequest pending and writes one join_request.created row", async () => {
    const channelId = await ownChannel();
    const anna = await requester("Anna");

    const response = await ask(channelId, anna.cookies);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      channelId,
      requesterId: anna.id,
      status: "pending",
      decidedAt: null,
      decidedBy: null,
    });
    const days = (Date.parse(body.expiresAt) - Date.parse(body.createdAt)) / 86_400_000;
    expect(days).toBeCloseTo(14, 3);
    const rows = await auditRows(response);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "join_request.created",
      outcome: "allowed",
      actor_id: anna.id,
      channel_id: channelId,
    });
    expect(await (await view(channelId, anna.cookies)).json()).toMatchObject({
      membership: "none",
      joinRequest: { status: "pending" },
    });
    expect(await (await view(channelId, vikram)).json()).toMatchObject({ pendingRequests: 1 });
  });

  it("AC-32 · a second request returns 409 request_pending, audited as denied", async () => {
    const channelId = await ownChannel();
    const ben = await requester("Ben");
    await pending(channelId, ben.cookies);

    const again = await ask(channelId, ben.cookies);

    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe("request_pending");
    const rows = await auditRows(again);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "join_request.created",
      outcome: "denied",
      reason: "request_pending",
    });
    const { count } = await db
      .from("join_request")
      .select("id", { count: "exact", head: true })
      .eq("channel_id", channelId);
    expect(count).toBe(1);
  });

  it("AC-32 · Meera (guest) gets 404 channel_not_found; a channel member 409 already_member; a public channel 403 forbidden_role", async () => {
    const channelId = await ownChannel();
    const publicId = await ownChannel("public");
    const cara = await requester("Cara");

    const guest = await ask(channelId, meera);
    expect(guest.status).toBe(404);
    expect((await guest.json()).error.code).toBe("channel_not_found");

    const member = await ask(channelId, vikram);
    expect(member.status).toBe(409);
    expect((await member.json()).error.code).toBe("already_member");
    expect(await auditRows(member)).toMatchObject([
      { action: "join_request.created", outcome: "denied", reason: "already_member" },
    ]);

    const open = await ask(publicId, cara.cookies);
    expect(open.status).toBe(403);
    expect((await open.json()).error.code).toBe("forbidden_role");
  });

  it("AC-32 · the 11th request in an hour returns 429 rate_limited with retryAfter", async () => {
    const dan = await requester("Dan");
    const earlier = await ownChannel();
    // Ten requests this hour (api.md §5), written directly: a test can't wait an hour.
    const { error } = await db.from("join_request").insert(
      Array.from({ length: 10 }, () => ({
        channel_id: earlier,
        workspace_id: ACME,
        requester_id: dan.id,
        status: "cancelled" as const,
      })),
    );
    expect(error).toBeNull();

    const response = await ask(await ownChannel(), dan.cookies);

    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.error.code).toBe("rate_limited");
    expect(body.error.retryAfter).toBeGreaterThan(3000);
    expect(body.error.retryAfter).toBeLessThanOrEqual(3600);
  });
});

describe("POST /api/join-requests/:id/approve and /decline", () => {
  it("AC-33 · a channel member approves → 200 approved; the requester is a member and reads messages; join_request.approved and channel.member_added rows", async () => {
    const channelId = await ownChannel();
    const eve = await requester("Eve");
    const id = await pending(channelId, eve.cookies);

    const response = await approve(id, vikram);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id,
      status: "approved",
      decidedBy: VIKRAM,
    });
    const actions = (await auditRows(response)).map((row) => `${row.action} ${row.outcome}`);
    expect(actions.sort()).toEqual([
      "channel.member_added allowed",
      "join_request.approved allowed",
    ]);
    expect(await (await view(channelId, eve.cookies)).json()).toMatchObject({
      membership: "member",
    });

    // AC-14 (5): under RLS, as the requester's browser would read it.
    const client = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } },
    );
    await client.auth.signInWithPassword({ email: eve.email, password: SEED_PASSWORD });
    const { data } = await client.from("channel").select("id").eq("id", channelId);
    expect(data).toEqual([{ id: channelId }]);
    expect(await (await view(channelId, vikram)).json()).toMatchObject({ pendingRequests: 0 });
  });

  it("AC-33 · decline → 200 declined; GET shows joinRequest declined; asking again returns 409 request_cooldown with retryAfter about 7 days", async () => {
    const channelId = await ownChannel();
    const finn = await requester("Finn");
    const id = await pending(channelId, finn.cookies);

    const response = await decline(id, vikram);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: "declined", decidedBy: VIKRAM });
    expect(await auditRows(response)).toMatchObject([
      { action: "join_request.declined", outcome: "allowed", target_id: finn.id },
    ]);
    const declined = await (await view(channelId, finn.cookies)).json();
    expect(declined).toMatchObject({ membership: "none", joinRequest: { status: "declined" } });

    const again = await ask(channelId, finn.cookies);
    expect(again.status).toBe(409);
    const body = await again.json();
    expect(body.error.code).toBe("request_cooldown");
    expect(body.error.retryAfter).toBeGreaterThan(7 * 86_400 - 120);
    expect(body.error.retryAfter).toBeLessThanOrEqual(7 * 86_400);
  });

  it("AC-33 · after 7 days (decided_at moved back) the requester may ask again", async () => {
    const channelId = await ownChannel();
    const gail = await requester("Gail");
    const id = await pending(channelId, gail.cookies);
    expect((await decline(id, vikram)).status).toBe(200);

    await db
      .from("join_request")
      .update({ decided_at: new Date(Date.now() - 7 * 86_400_000 - 60_000).toISOString() })
      .eq("id", id);

    expect(await (await view(channelId, gail.cookies)).json()).toMatchObject({
      joinRequest: null,
    });
    expect((await ask(channelId, gail.cookies)).status).toBe(201);
  });

  it("AC-33 · a workspace member outside the channel gets 403 not_a_member, audited; an already decided request 404 join_request_not_found", async () => {
    const channelId = await ownChannel();
    const hal = await requester("Hal");
    const id = await pending(channelId, hal.cookies);

    const outsider = await approve(id, priya);
    expect(outsider.status).toBe(403);
    expect((await outsider.json()).error.code).toBe("not_a_member");
    expect(await auditRows(outsider)).toMatchObject([
      { action: "join_request.approved", outcome: "denied", reason: "not_a_member" },
    ]);

    expect((await decline(id, vikram)).status).toBe(200);
    const twice = await approve(id, vikram);
    expect(twice.status).toBe(404);
    expect((await twice.json()).error.code).toBe("join_request_not_found");
    expect(await auditRows(twice)).toMatchObject([
      { action: "join_request.approved", outcome: "denied", reason: "join_request_not_found" },
    ]);

    const unknown = await approve(randomUUID(), vikram);
    expect(unknown.status).toBe(404);
    const notUuid = await decline("not-a-uuid", vikram);
    expect(notUuid.status).toBe(404);
    expect((await notUuid.json()).error.code).toBe("join_request_not_found");
  });

  it("AC-33 · Meera, a guest in #project-x, can't decide its requests (403 forbidden_role)", async () => {
    const ivy = await requester("Ivy");
    const id = await pending(PROJECT_X, ivy.cookies);

    const response = await approve(id, meera);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect((await decline(id, priya)).status).toBe(200); // Priya, a member, tidies up
  });

  it("AC-34 · approving a request past expires_at returns 410 join_request_expired; the requester may ask again; pendingRequests leaves it out", async () => {
    const channelId = await ownChannel();
    const jay = await requester("Jay");
    const id = await pending(channelId, jay.cookies);
    await db
      .from("join_request")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", id);

    expect(await (await view(channelId, vikram)).json()).toMatchObject({ pendingRequests: 0 });
    expect(await (await view(channelId, jay.cookies)).json()).toMatchObject({ joinRequest: null });

    const response = await approve(id, vikram);
    expect(response.status).toBe(410);
    expect((await response.json()).error.code).toBe("join_request_expired");
    expect(await auditRows(response)).toMatchObject([
      { action: "join_request.approved", outcome: "denied", reason: "join_request_expired" },
    ]);

    expect((await ask(channelId, jay.cookies)).status).toBe(201);
    const { data } = await db.from("join_request").select("status").eq("id", id).single();
    expect(data?.status).toBe("expired");
  });
});
