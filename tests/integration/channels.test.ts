import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { GET as getChannel } from "@/app/api/channels/[id]/route";
import { POST as joinChannel } from "@/app/api/channels/[id]/join/route";
import { POST as leaveChannel } from "@/app/api/channels/[id]/leave/route";
import { POST as addMember } from "@/app/api/channels/[id]/members/route";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { createServiceClient } from "@/lib/supabase/service";
import type { Database } from "@/lib/supabase/database.types";
import {
  ACME,
  APP_URL,
  FINANCE,
  GENERAL,
  PRIYA,
  SEED_PASSWORD,
  params,
  post,
  sessionFor,
} from "./support/http";

// Slice 1 · private channel integrity (docs/plans/slice-1.md PR 3; docs/trd.md §5.4).
// GET /api/channels/:id, POST …/join, …/members, …/leave and the AC-14 conditions at the API.

const ARJUN = "a0000000-0000-4000-8000-000000000001";
const MEERA = "a0000000-0000-4000-8000-000000000003";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";

const db = createServiceClient(); // test-only: audit rows and restoring seed memberships
let priya: string[];
let meera: string[];
let arjun: string[];
let vikram: string[];

beforeAll(async () => {
  [priya, meera, arjun, vikram] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
    sessionFor("arjun@acme.test"),
    sessionFor("vikram@acme.test"),
  ]);
});

// The tests share the seeded database: put the seed memberships back after each one.
afterEach(async () => {
  await db.from("channel_member").delete().eq("channel_id", FINANCE).in("user_id", [ARJUN, PRIYA]);
  await db
    .from("channel_member")
    .upsert(
      { channel_id: GENERAL, user_id: PRIYA, workspace_id: ACME },
      { onConflict: "channel_id,user_id", ignoreDuplicates: true },
    );
});

function get(channelId: string, cookies: string[]) {
  const request = new NextRequest(new URL(`/api/channels/${channelId}`, APP_URL), {
    headers: cookies.length ? { cookie: cookies.join("; ") } : {},
  });
  return getChannel(request, params({ id: channelId }));
}

const send = (channelId: string, cookies: string[], body = "Hello", clientMsgId = randomUUID()) =>
  postMessage(
    post(`/api/channels/${channelId}/messages`, { body, clientMsgId }, { cookies }),
    params({ id: channelId }),
  );

const join = (channelId: string, cookies: string[]) =>
  joinChannel(
    post(`/api/channels/${channelId}/join`, undefined, { cookies }),
    params({ id: channelId }),
  );

const add = (channelId: string, userId: string, cookies: string[]) =>
  addMember(
    post(`/api/channels/${channelId}/members`, { userId }, { cookies }),
    params({ id: channelId }),
  );

const leave = (channelId: string, cookies: string[]) =>
  leaveChannel(
    post(`/api/channels/${channelId}/leave`, undefined, { cookies }),
    params({ id: channelId }),
  );

async function auditRows(response: Response) {
  const requestId = response.headers.get("x-request-id")!;
  const { data, error } = await db.from("audit_event").select("*").eq("request_id", requestId);
  if (error) throw error;
  return data;
}

async function messageCount(clientMsgId: string) {
  const { count } = await db
    .from("message")
    .select("id", { count: "exact", head: true })
    .eq("client_msg_id", clientMsgId);
  return count;
}

/** A supabase-js client signed in as a seed user, as a browser would hold it. */
async function userClient(email: string) {
  const client = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw error;
  return client;
}

describe("GET /api/channels/:id", () => {
  it("AC-07 · returns name and lock of #finance to Priya, with no topic or counts", async () => {
    const response = await get(FINANCE, priya);

    expect(response.status).toBe(200);
    const view = await response.json();
    expect(view).toEqual({
      id: FINANCE,
      name: "finance",
      visibility: "private",
      kind: "channel", // Slice 9: still only name, lock and kind, nothing of the content
      membership: "none",
      canJoin: false,
      joinRequest: null,
    });
  });

  it("AC-07 · returns 404 channel_not_found to Meera (guest) for #finance", async () => {
    const response = await get(FINANCE, meera);

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
  });

  it("AC-37 · returns 404 channel_not_found to Meera (guest) for #general", async () => {
    const response = await get(GENERAL, meera);

    expect(response.status).toBe(404);
  });

  it("returns the full view to a channel member", async () => {
    const response = await get(FINANCE, vikram);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ membership: "member", memberCount: 1 });
  });

  it("returns 401 unauthenticated without a session", async () => {
    expect((await get(FINANCE, [])).status).toBe(401);
  });
});

describe("AC-14 · a non-member cannot post to a private channel", () => {
  it("AC-14 c2 · POST /api/channels/finance/messages as Priya returns 403 not_a_member and inserts nothing", async () => {
    const clientMsgId = randomUUID();

    const response = await send(FINANCE, priya, "Can I see the budget?", clientMsgId);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
    expect(await messageCount(clientMsgId)).toBe(0);
  });

  it("AC-14 c2 · a direct Supabase insert as Priya is rejected", async () => {
    const client = await userClient("priya@acme.test");
    const clientMsgId = randomUUID();

    const { error } = await client.from("message").insert({
      channel_id: FINANCE,
      author_id: PRIYA,
      body: "Sneaking in",
      client_msg_id: clientMsgId,
      seq: 999_999,
      change_seq: 999_999,
    });

    expect(error).not.toBeNull();
    expect(await messageCount(clientMsgId)).toBe(0);
  });

  it("AC-14 c2 · Meera posting to #general gets 404 channel_not_found", async () => {
    const response = await send(GENERAL, meera);

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
  });

  it("AC-14 c3 · a blocked post writes exactly one channel.post_denied row (actor Priya, outcome denied)", async () => {
    const response = await send(FINANCE, priya);

    const rows = await auditRows(response);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "channel.post_denied",
      outcome: "denied",
      actor_id: PRIYA,
      channel_id: FINANCE,
      workspace_id: ACME,
      reason: "not_a_member",
    });
  });

  it("AC-14 c4 · Meera posts in #project-x → 201 and Priya can read it", async () => {
    const clientMsgId = randomUUID();

    const response = await send(PROJECT_X, meera, "Draft is ready for review", clientMsgId);

    expect(response.status).toBe(201);
    const { id } = await response.json();
    const client = await userClient("priya@acme.test");
    const { data } = await client.from("message").select("id, author_id").eq("id", id);
    expect(data).toEqual([{ id, author_id: MEERA }]);
  });

  it("AC-14 c5 · Vikram adds Priya → 201; Priya's post then returns 201", async () => {
    expect((await send(FINANCE, priya)).status).toBe(403);

    const added = await add(FINANCE, PRIYA, vikram);

    expect(added.status).toBe(201);
    expect(await added.json()).toEqual({ channelId: FINANCE, userId: PRIYA });
    const rows = await auditRows(added);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "channel.member_added",
      outcome: "allowed",
      actor_id: VIKRAM,
      target_id: PRIYA,
    });
    expect((await send(FINANCE, priya)).status).toBe(201);
  });

  it("AC-14 c5 · Priya can't add herself to #finance (403 not_a_member, audited)", async () => {
    const response = await add(FINANCE, PRIYA, priya);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
    const rows = await auditRows(response);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: "denied", actor_id: PRIYA, reason: "not_a_member" });
  });

  it("AC-14 c6 · Arjun's post before joining returns 403 not_a_member", async () => {
    const view = await (await get(FINANCE, arjun)).json();
    expect(view).toMatchObject({ membership: "none", canJoin: true });
    expect(view).not.toHaveProperty("topic");

    const response = await send(FINANCE, arjun);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
  });

  it("AC-14 c6 · Arjun joins #finance → 200 ChannelView and one channel.admin_joined row; post → 201", async () => {
    const joined = await join(FINANCE, arjun);

    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({
      id: FINANCE,
      membership: "member",
      memberCount: 2,
    });
    const rows = await auditRows(joined);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "channel.admin_joined",
      outcome: "allowed",
      actor_id: ARJUN,
      channel_id: FINANCE,
      workspace_id: ACME,
    });
    expect((await send(FINANCE, arjun)).status).toBe(201);
  });

  it("AC-14 c6 · a member joining #finance gets 403 forbidden_role, audited", async () => {
    const response = await join(FINANCE, priya);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    const rows = await auditRows(response);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: "denied", actor_id: PRIYA, reason: "forbidden_role" });
  });
});

describe("POST /api/channels/:id/leave", () => {
  it("AC-15 · after leaving, Priya's earlier message still shows her as author", async () => {
    const posted = await send(GENERAL, priya, "Before I go");
    const { id } = await posted.json();

    const response = await leave(GENERAL, priya);

    expect(response.status).toBe(204);
    const client = await userClient("vikram@acme.test");
    const { data } = await client
      .from("message")
      .select("id, author_id, author:profile!message_author_id_fkey(display_name)")
      .eq("id", id)
      .single();
    expect(data).toMatchObject({ id, author_id: PRIYA, author: { display_name: "Priya" } });
  });

  it("returns 403 not_a_member when leaving a channel you aren't in", async () => {
    const response = await leave(FINANCE, priya);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
  });
});
