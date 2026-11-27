import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { POST as markSeen } from "@/app/api/mentions/seen/route";
import { DELETE as deleteMessage } from "@/app/api/messages/[id]/route";
import { threadReplies } from "@/lib/messages/read";
import { createServiceClient } from "@/lib/supabase/service";
import type { Database } from "@/lib/supabase/database.types";
import {
  ACME,
  FINANCE,
  GENERAL,
  PRIYA,
  SEED_PASSWORD,
  params,
  post,
  send,
  sessionFor,
} from "./support/http";

// Slice 5 PR 3 (docs/plans/slice-5.md) · replies through POST /api/channels/:id/messages,
// POST /api/mentions/seen and the thread read (docs/api.md §3.5, §4). AC-20, AC-21, AC-22,
// AC-23, AC-36. Every test posts its own parent with a random suffix; no seed message changes.

const db = createServiceClient(); // test-only checks of rows the user can't read
const created: string[] = [];
let arjun: string[];
let priya: string[];
let vikram: string[];
let meera: string[];

beforeAll(async () => {
  [arjun, priya, vikram, meera] = await Promise.all([
    sessionFor("arjun@acme.test"),
    sessionFor("priya@acme.test"),
    sessionFor("vikram@acme.test"),
    sessionFor("meera@acme.test"),
  ]);
});

// Keep these posts out of the next file's rate-limit window (10 per user in 10 s; Slice 2 lesson).
afterAll(async () => {
  if (created.length === 0) return;
  const { error } = await db
    .from("message")
    .update({ created_at: new Date(Date.now() - 60_000).toISOString() })
    .in("id", created);
  if (error) throw error;
});

const suffix = () => randomUUID().slice(0, 8);

function postAs(
  cookies: string[],
  channelId: string,
  body: string,
  parentId: string | null = null,
  clientMsgId = randomUUID(),
) {
  return postMessage(
    post(`/api/channels/${channelId}/messages`, { body, clientMsgId, parentId }, { cookies }),
    params({ id: channelId }),
  );
}

/** Posts through the API and returns the created message. */
async function posted(
  cookies: string[],
  channelId: string,
  body: string,
  parentId: string | null = null,
) {
  const response = await postAs(cookies, channelId, body, parentId);
  expect(response.status).toBe(201);
  const message = await response.json();
  created.push(message.id);
  return message;
}

const seen = (body: unknown, cookies: string[]) =>
  markSeen(post("/api/mentions/seen", body, { cookies }));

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

async function countByClientMsgId(clientMsgId: string) {
  const { count } = await db
    .from("message")
    .select("id", { count: "exact", head: true })
    .eq("client_msg_id", clientMsgId);
  return count;
}

describe("replies (AC-20, AC-21)", () => {
  it("AC-20 · a reply returns 201 with parentId and the parent reads replyCount 1", async () => {
    const parent = await posted(arjun, GENERAL, `Thread about the offsite ${suffix()}`);

    const reply = await posted(priya, GENERAL, "Count me in", parent.id);

    expect(reply).toMatchObject({ parentId: parent.id, channelId: GENERAL, body: "Count me in" });
    const client = await userClient("priya@acme.test");
    const { data: row } = await client
      .from("message")
      .select("reply_count, last_reply_at")
      .eq("id", parent.id)
      .single();
    expect(row?.reply_count).toBe(1);
    expect(row?.last_reply_at).not.toBeNull();
    const replies = await threadReplies(client, ACME, parent.id, PRIYA);
    expect(replies.map((m) => m.id)).toEqual([reply.id]);
    expect(replies[0]).toMatchObject({ parentId: parent.id, clientMsgId: reply.clientMsgId });
  });

  it("AC-20 · a reply to a reply returns 422 invalid_parent and inserts nothing", async () => {
    const parent = await posted(arjun, GENERAL, `Nested thread ${suffix()}`);
    const reply = await posted(priya, GENERAL, "First reply", parent.id);
    const clientMsgId = randomUUID();

    const response = await postAs(vikram, GENERAL, "Reply to the reply", reply.id, clientMsgId);

    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("invalid_parent");
    expect(await countByClientMsgId(clientMsgId)).toBe(0);
  });

  it("AC-21 · Priya replying in #finance gets 403 not_a_member and one channel.post_denied audit row", async () => {
    const parent = await posted(vikram, FINANCE, `Budget thread ${suffix()}`);
    const clientMsgId = randomUUID();

    const response = await postAs(priya, FINANCE, "Can I see it?", parent.id, clientMsgId);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
    const requestId = response.headers.get("x-request-id")!;
    const { data: audit } = await db.from("audit_event").select("*").eq("request_id", requestId);
    expect(audit).toHaveLength(1);
    expect(audit![0]).toMatchObject({
      action: "channel.post_denied",
      outcome: "denied",
      actor_id: PRIYA,
      channel_id: FINANCE,
      reason: "not_a_member",
    });
    expect(await countByClientMsgId(clientMsgId)).toBe(0);
  });

  it("AC-21 · Meera's direct read of #general replies returns 0 rows", async () => {
    const parent = await posted(arjun, GENERAL, `Guests can't see this ${suffix()}`);
    await posted(priya, GENERAL, "Neither this", parent.id);
    const client = await userClient("meera@acme.test");

    const { data, error } = await client.from("message").select("id").eq("parent_id", parent.id);

    expect(error).toBeNull();
    expect(data).toEqual([]);
    expect(
      await threadReplies(client, ACME, parent.id, "a0000000-0000-4000-8000-000000000003"),
    ).toEqual([]);
    // The same request through the API is refused: Meera isn't in #general (AC-37).
    const response = await postAs(meera, GENERAL, "Hello?", parent.id);
    expect(response.status).toBe(404);
  });
});

describe("mentions (AC-22, AC-23)", () => {
  it('AC-22 · posting "<@priya>" returns mentions [priya] and Priya reads one mention row', async () => {
    const message = await posted(arjun, GENERAL, `Hey <@${PRIYA}>, review ${suffix()}?`);

    expect(message.mentions).toEqual([PRIYA]);
    const client = await userClient("priya@acme.test");
    const { data: rows } = await client
      .from("message_mention")
      .select("message_id, user_id, channel_id, seen_at")
      .eq("message_id", message.id);
    expect(rows).toEqual([
      { message_id: message.id, user_id: PRIYA, channel_id: GENERAL, seen_at: null },
    ]);
  });

  it("AC-23 · POST /api/mentions/seen returns 204 and sidebar_state's mention_count drops", async () => {
    const message = await posted(vikram, GENERAL, `<@${PRIYA}> numbers ${suffix()}`);
    const client = await userClient("priya@acme.test");
    const count = async () => {
      const { data, error } = await client.rpc("sidebar_state", { ws: ACME });
      if (error) throw error;
      return data.find((row) => row.id === GENERAL)!.mention_count;
    };
    const before = await count();
    expect(before).toBeGreaterThanOrEqual(1);

    const response = await seen({ messageIds: [message.id] }, priya);

    expect(response.status).toBe(204);
    expect(await count()).toBe(before - 1);
    const { data: row } = await db
      .from("message_mention")
      .select("seen_at")
      .eq("message_id", message.id)
      .eq("user_id", PRIYA)
      .single();
    expect(row?.seen_at).not.toBeNull();
  });

  it("AC-23 · POST /api/mentions/seen with 101 ids returns 400 validation_failed", async () => {
    const response = await seen(
      { messageIds: Array.from({ length: 101 }, () => randomUUID()) },
      priya,
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("validation_failed");
  });

  it("AC-23 · POST /api/mentions/seen without a session returns 401", async () => {
    const response = await seen({ messageIds: [randomUUID()] }, []);

    expect(response.status).toBe(401);
  });

  it("AC-23 · POST /api/mentions/seen from another origin returns 403 forbidden_origin", async () => {
    const response = await markSeen(
      send(
        "POST",
        "/api/mentions/seen",
        { messageIds: [randomUUID()] },
        {
          cookies: priya,
          headers: { origin: "https://evil.example" },
        },
      ),
    );

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_origin");
  });
});

describe("deleted parent (AC-36)", () => {
  it("AC-36 · deleting a parent with replies returns 204; the parent reads deleted with replyCount kept", async () => {
    const parent = await posted(vikram, GENERAL, `Soon deleted ${suffix()}`);
    const reply = await posted(priya, GENERAL, "A reply that stays", parent.id);

    const response = await deleteMessage(
      send("DELETE", `/api/messages/${parent.id}`, undefined, { cookies: vikram }),
      params({ id: parent.id }),
    );

    expect(response.status).toBe(204);
    const client = await userClient("priya@acme.test");
    const { data: row } = await client
      .from("message")
      .select("deleted_at, reply_count")
      .eq("id", parent.id)
      .single();
    expect(row?.deleted_at).not.toBeNull();
    expect(row?.reply_count).toBe(1);
    const replies = await threadReplies(client, ACME, parent.id, PRIYA);
    expect(replies.map((m) => m.id)).toEqual([reply.id]);
  });
});
