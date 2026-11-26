import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as addMember } from "@/app/api/channels/[id]/members/route";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { POST as markRead } from "@/app/api/channels/[id]/read/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { messagesAroundUnread } from "@/lib/messages/read";
import { createServiceClient } from "@/lib/supabase/service";
import type { Database } from "@/lib/supabase/database.types";
import { ACME, FINANCE, PRIYA, SEED_PASSWORD, params, post, sessionFor } from "./support/http";

// Slice 6 PR 3 (docs/plans/slice-6.md) · POST /api/channels/:id/read (docs/api.md §3.3),
// sidebar_state's unread_count and the open-at-first-unread read (api.md §4). AC-26, AC-27.
// Seed memberships start at last_read_seq 0, so every test makes its own private channel with a
// random suffix and asserts on that channel only.

const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const db = createServiceClient(); // test-only: audit rows, last_read_seq, seeding many messages
const channels: string[] = [];
const messages: string[] = [];
let priya: string[];
let vikram: string[];

beforeAll(async () => {
  [priya, vikram] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("vikram@acme.test"),
  ]);
});

afterAll(async () => {
  // Out of the next file's rate-limit window (Slice 2 lesson), and under the 200-channel cap.
  if (messages.length)
    await db
      .from("message")
      .update({ created_at: new Date(Date.now() - 60_000).toISOString() })
      .in("id", messages);
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

/** A private channel of Priya's with Vikram in it. */
async function ownChannel(): Promise<string> {
  const name = `unread-${randomUUID().slice(0, 8)}`;
  const response = await createChannel(
    post(`/api/workspaces/${ACME}/channels`, { name, visibility: "private" }, { cookies: priya }),
    params({ wsId: ACME }),
  );
  expect(response.status).toBe(201);
  const { id } = await response.json();
  channels.push(id);
  const added = await addMember(
    post(`/api/channels/${id}/members`, { userId: VIKRAM }, { cookies: priya }),
    params({ id }),
  );
  expect(added.status).toBe(201);
  return id;
}

async function posted(cookies: string[], channelId: string, body: string) {
  const response = await postMessage(
    post(
      `/api/channels/${channelId}/messages`,
      { body, clientMsgId: randomUUID(), parentId: null },
      { cookies },
    ),
    params({ id: channelId }),
  );
  expect(response.status).toBe(201);
  const message = await response.json();
  messages.push(message.id);
  return message as { id: string; seq: number };
}

const read = (channelId: string, body: unknown, cookies: string[]) =>
  markRead(post(`/api/channels/${channelId}/read`, body, { cookies }), params({ id: channelId }));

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

async function unreadCount(channelId: string) {
  const client = await userClient("priya@acme.test");
  const { data, error } = await client.rpc("sidebar_state", { ws: ACME });
  if (error) throw error;
  return data.find((row) => row.id === channelId)?.unread_count;
}

async function lastReadSeq(channelId: string) {
  const { data, error } = await db
    .from("channel_member")
    .select("last_read_seq")
    .eq("channel_id", channelId)
    .eq("user_id", PRIYA)
    .single();
  if (error) throw error;
  return data.last_read_seq;
}

describe("POST /api/channels/:id/read (AC-27)", () => {
  it("AC-27 · POST /read returns 204 and sidebar_state's unread_count for that channel drops to 0", async () => {
    const channel = await ownChannel();
    await posted(vikram, channel, "First");
    const newest = await posted(vikram, channel, "Second");
    expect(await unreadCount(channel)).toBe(2);

    const response = await read(channel, { seq: newest.seq }, priya);

    expect(response.status).toBe(204);
    expect(await unreadCount(channel)).toBe(0);
    expect(await lastReadSeq(channel)).toBe(newest.seq);
  });

  it("AC-27 · POST /read with a lower seq returns 204 and last_read_seq doesn't move back", async () => {
    const channel = await ownChannel();
    const first = await posted(vikram, channel, "One");
    const second = await posted(vikram, channel, "Two");
    expect((await read(channel, { seq: second.seq }, priya)).status).toBe(204);

    const response = await read(channel, { seq: first.seq }, priya);

    expect(response.status).toBe(204);
    expect(await lastReadSeq(channel)).toBe(second.seq);
  });

  it("AC-27 · Priya's POST /read on #finance returns 403 not_a_member and writes one channel.read_denied row", async () => {
    const response = await read(FINANCE, { seq: 1 }, priya);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
    const requestId = response.headers.get("x-request-id")!;
    const { data: audit } = await db.from("audit_event").select("*").eq("request_id", requestId);
    expect(audit).toHaveLength(1);
    expect(audit![0]).toMatchObject({
      action: "channel.read_denied",
      outcome: "denied",
      actor_id: PRIYA,
      channel_id: FINANCE,
      target_type: "channel",
      target_id: FINANCE,
      reason: "not_a_member",
    });
  });

  it("AC-27 · POST /read with seq -1 or extra keys returns 400 validation_failed", async () => {
    const channel = await ownChannel();
    for (const body of [{ seq: -1 }, { seq: 1, lastReadSeq: 1 }, { seq: 1.5 }, {}]) {
      const response = await read(channel, body, priya);
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
    expect(await lastReadSeq(channel)).toBe(0);
  });

  it("returns 404 channel_not_found for an unknown channel", async () => {
    const response = await read(randomUUID(), { seq: 1 }, priya);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await read(FINANCE, { seq: 1 }, []);
    expect(response.status).toBe(401);
  });
});

describe("unread counts (AC-26)", () => {
  it("AC-26 · a message from Vikram raises Priya's unread_count; her own message doesn't", async () => {
    const channel = await ownChannel();
    expect(await unreadCount(channel)).toBe(0);

    await posted(vikram, channel, "Did the numbers land?");
    expect(await unreadCount(channel)).toBe(1);

    await posted(priya, channel, "Checking now");
    expect(await unreadCount(channel)).toBe(1);
  });
});

describe("open at the first unread (AC-27, api.md §4)", () => {
  it("AC-27 · messagesAroundUnread returns 25 before and 25 after last_read_seq, top level only", async () => {
    const channel = await ownChannel();
    // 60 top-level messages from Vikram, each with a reply from Priya, through post_message.
    // Each row is backdated at once so the 10-in-10 s rate limit doesn't apply.
    const top: number[] = [];
    for (let i = 1; i <= 60; i++) {
      const { data, error } = await db.rpc("post_message", {
        p_actor: VIKRAM,
        p_channel: channel,
        p_body: `Message ${i}`,
        p_client_msg_id: randomUUID(),
        p_parent: null as unknown as string,
      });
      if (error) throw error;
      const message = (data as { message: { id: string; seq: number } }).message;
      messages.push(message.id);
      top.push(message.seq);
      const reply = await db.rpc("post_message", {
        p_actor: PRIYA,
        p_channel: channel,
        p_body: `Reply ${i}`,
        p_client_msg_id: randomUUID(),
        p_parent: message.id,
      });
      if (reply.error) throw reply.error;
      const replyId = (reply.data as { message: { id: string } }).message.id;
      messages.push(replyId);
      await db
        .from("message")
        .update({ created_at: new Date(Date.now() - 60_000).toISOString() })
        .in("id", [message.id, replyId]);
    }
    const lastRead = top[29]; // the 30th message
    await db
      .from("channel_member")
      .update({ last_read_seq: lastRead })
      .eq("channel_id", channel)
      .eq("user_id", PRIYA);
    const client = await userClient("priya@acme.test");

    const around = await messagesAroundUnread(client, ACME, channel, PRIYA, lastRead);

    expect(around).toHaveLength(50);
    expect(around.every((m) => m.parentId === null)).toBe(true);
    expect(around.map((m) => m.seq)).toEqual([...top.slice(5, 30), ...top.slice(30, 55)]);
  });
});
