import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE as unfollow, PUT as follow } from "@/app/api/messages/[id]/follow/route";
import { POST as markUnread } from "@/app/api/messages/[id]/unread/route";
import { POST as threadRead } from "@/app/api/threads/[id]/read/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { POST as markRead } from "@/app/api/workspaces/[wsId]/unreads/read/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, post, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 18 (docs/plans/slice-18.md §3.4) · PUT and DELETE /api/messages/:id/follow, POST
// /api/messages/:id/unread, POST /api/threads/:id/read and POST /api/workspaces/:wsId/unreads/read
// (docs/api.md §3.5d). AC-86, AC-87, AC-88, AC-90. The author is a workspace member made for the
// test, so the seed users' posting limit isn't touched; the channels are the test's own.

const MEERA = "a0000000-0000-4000-8000-000000000003";
const db = createServiceClient(); // test-only: rows and audit the API doesn't expose
const channels: string[] = [];
let author: { id: string; cookies: string[] };
let priya: string[];
let meera: string[];
let privateId: string;
let publicId: string;
let top: string;
let second: string;
let reply: string;
let inPublic: string;

async function postAs(actor: string, channel: string, body: string, parent: string | null = null) {
  const posted = await db.rpc("post_message", {
    p_actor: actor,
    p_channel: channel,
    p_parent: parent as unknown as string,
    p_body: body,
    p_client_msg_id: randomUUID(),
  });
  if (posted.error) throw posted.error;
  return (posted.data as { message: { id: string } }).message.id;
}

async function makeChannel(visibility: "public" | "private") {
  const created = await createChannel(
    send(
      "POST",
      `/api/workspaces/${ACME}/channels`,
      { name: `cu-${randomUUID().slice(0, 8)}`, visibility },
      { cookies: author.cookies },
    ),
    params({ wsId: ACME }),
  );
  expect(created.status).toBe(201);
  const id = (await created.json()).id as string;
  channels.push(id);
  return id;
}

beforeAll(async () => {
  const user = await createTestUser("catchup");
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (error) throw error;
  author = { id: user.id, cookies: await sessionFor(user.email) };
  [priya, meera] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
  ]);
  privateId = await makeChannel("private");
  publicId = await makeChannel("public");
  const member = await db
    .from("channel_member")
    .insert({ channel_id: privateId, user_id: PRIYA, workspace_id: ACME });
  if (member.error) throw member.error;
  top = await postAs(author.id, privateId, "catch-up secret one");
  second = await postAs(author.id, privateId, "catch-up secret two");
  reply = await postAs(author.id, privateId, "a reply", top);
  inPublic = await postAs(author.id, publicId, "in the open");
});

afterAll(async () => {
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

const code = async (response: Response) => (await response.json()).error.code as string;
const followCall = (
  handler: typeof follow,
  method: "PUT" | "DELETE",
  cookies: string[],
  id: string,
) => handler(send(method, `/api/messages/${id}/follow`, undefined, { cookies }), params({ id }));
const unreadCall = (cookies: string[], id: string) =>
  markUnread(send("POST", `/api/messages/${id}/unread`, undefined, { cookies }), params({ id }));
const following = async (user: string, thread: string) =>
  (
    await db
      .from("thread_follow")
      .select("following")
      .eq("user_id", user)
      .eq("message_id", thread)
      .maybeSingle()
  ).data?.following ?? null;
const audits = async (action: string, actor: string, target: string) =>
  (
    await db
      .from("audit_event")
      .select("outcome, reason, target_id, metadata")
      .eq("action", action)
      .eq("actor_id", actor)
      .eq("target_id", target)
  ).data ?? [];
const lastRead = async (user: string, channel: string) =>
  (
    await db
      .from("channel_member")
      .select("last_read_seq")
      .eq("user_id", user)
      .eq("channel_id", channel)
      .maybeSingle()
  ).data?.last_read_seq ?? null;

describe("PUT and DELETE /api/messages/:id/follow", () => {
  it("AC-90 c3 · the starter follows on the first reply, unfollows with DELETE, follows again with PUT (idempotent)", async () => {
    expect(await following(author.id, top)).toBe(true);
    expect((await followCall(unfollow, "DELETE", author.cookies, top)).status).toBe(204);
    expect(await following(author.id, top)).toBe(false);
    expect((await followCall(unfollow, "DELETE", author.cookies, top)).status).toBe(204);
    expect((await followCall(follow, "PUT", author.cookies, top)).status).toBe(204);
    expect((await followCall(follow, "PUT", author.cookies, top)).status).toBe(204);
    expect(await following(author.id, top)).toBe(true);
  });

  it("AC-90 c4 · a member reading a public channel without joining may follow its thread", async () => {
    expect((await followCall(follow, "PUT", priya, inPublic)).status).toBe(204);
    expect(await following(PRIYA, inPublic)).toBe(true);
  });

  it("AC-37 c1 · a guest outside the channel gets 404 message_not_found, audited without text", async () => {
    const response = await followCall(follow, "PUT", meera, top);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("message_not_found");
    expect(await following(MEERA, top)).toBeNull();
    const rows = await audits("thread.follow_denied", MEERA, top);
    expect(rows.at(-1)).toMatchObject({ outcome: "denied", reason: "message_not_found" });
    expect(JSON.stringify(rows)).not.toContain("secret");
  });

  it("AC-90 c4 · a reply is 400 validation_failed, audited", async () => {
    const response = await followCall(follow, "PUT", priya, reply);
    expect(response.status).toBe(400);
    expect(await code(response)).toBe("validation_failed");
    expect((await audits("thread.follow_denied", PRIYA, reply)).length).toBeGreaterThanOrEqual(1);
  });

  it("AC-90 c4 · 404 for an unknown or malformed id, 401 without a session", async () => {
    expect((await followCall(follow, "PUT", priya, randomUUID())).status).toBe(404);
    expect((await followCall(follow, "PUT", priya, "not-a-uuid")).status).toBe(404);
    expect((await followCall(follow, "PUT", [], top)).status).toBe(401);
  });
});

describe("POST /api/threads/:id/read", () => {
  it("AC-87 c4 · marks a followed thread read; 204 whatever the id, 400 for a malformed one, 401 signed out", async () => {
    const call = (cookies: string[], id: string) =>
      threadRead(send("POST", `/api/threads/${id}/read`, undefined, { cookies }), params({ id }));
    await db
      .from("thread_follow")
      .update({ last_read_seq: 0 })
      .eq("user_id", author.id)
      .eq("message_id", top);
    expect((await call(author.cookies, top)).status).toBe(204);
    const { data } = await db
      .from("thread_follow")
      .select("last_read_seq")
      .eq("user_id", author.id)
      .eq("message_id", top)
      .single();
    expect(data?.last_read_seq).toBeGreaterThan(0);
    expect((await call(meera, top)).status).toBe(204); // ignored: she can't read it
    expect((await call(priya, randomUUID())).status).toBe(204);
    expect((await call(priya, "nope")).status).toBe(400);
    expect((await call([], top)).status).toBe(401);
  });
});

describe("POST /api/messages/:id/unread", () => {
  it("AC-88 c1 · moves the read position to just before the message and answers it", async () => {
    await db
      .from("channel_member")
      .update({ last_read_seq: 999 })
      .eq("user_id", PRIYA)
      .eq("channel_id", privateId);
    const seq = (await db.from("message").select("seq").eq("id", second).single()).data!.seq;
    const response = await unreadCall(priya, second);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ channelId: privateId, lastReadSeq: seq - 1 });
    expect(await lastRead(PRIYA, privateId)).toBe(seq - 1);
  });

  it("AC-88 c3 · a reply is 400, a public channel she hasn't joined is 403 not_a_member, both audited", async () => {
    const onReply = await unreadCall(priya, reply);
    expect(onReply.status).toBe(400);
    expect(await code(onReply)).toBe("validation_failed");
    const notJoined = await unreadCall(priya, inPublic);
    expect(notJoined.status).toBe(403);
    expect(await code(notJoined)).toBe("not_a_member");
    expect((await audits("message.unread_denied", PRIYA, inPublic)).at(-1)).toMatchObject({
      outcome: "denied",
      reason: "not_a_member",
    });
  });

  it("AC-37 c1 · a guest outside the channel gets 404, audited; 401 signed out", async () => {
    const response = await unreadCall(meera, top);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("message_not_found");
    expect((await audits("message.unread_denied", MEERA, top)).length).toBeGreaterThanOrEqual(1);
    expect((await unreadCall([], top)).status).toBe(401);
  });
});

describe("POST /api/workspaces/:wsId/unreads/read", () => {
  const call = (cookies: string[], body: unknown, wsId = ACME) =>
    markRead(post(`/api/workspaces/${wsId}/unreads/read`, body, { cookies }), params({ wsId }));

  it("AC-86 c3 · Mark as read moves the read position forward to the seq shown, and ignores conversations she isn't in", async () => {
    await db
      .from("channel_member")
      .update({ last_read_seq: 0 })
      .eq("user_id", PRIYA)
      .eq("channel_id", privateId);
    const seq = (await db.from("message").select("seq").eq("id", top).single()).data!.seq;
    const response = await call(priya, {
      conversations: [
        { channelId: privateId, seq },
        { channelId: publicId, seq: 5 },
      ],
    });
    expect(response.status).toBe(204);
    expect(await lastRead(PRIYA, privateId)).toBe(seq);
    expect(await lastRead(PRIYA, publicId)).toBeNull();
  });

  it("AC-86 c4 · Mark all as read stops at each conversation's last message", async () => {
    expect(
      (await call(priya, { conversations: [{ channelId: privateId, seq: 1e9 }] })).status,
    ).toBe(204);
    const last = (await db.from("channel").select("last_seq").eq("id", privateId).single()).data!
      .last_seq;
    expect(await lastRead(PRIYA, privateId)).toBe(last);
  });

  it("AC-86 c4 · 400 for a bad body, 404 workspace_not_found for an outsider workspace, 401 signed out", async () => {
    expect((await call(priya, { conversations: [] })).status).toBe(400);
    expect((await call(priya, { conversations: [{ channelId: privateId, seq: -1 }] })).status).toBe(
      400,
    );
    const outside = await call(
      priya,
      { conversations: [{ channelId: privateId, seq: 1 }] },
      randomUUID(),
    );
    expect(outside.status).toBe(404);
    expect(await code(outside)).toBe("workspace_not_found");
    expect((await call([], { conversations: [{ channelId: privateId, seq: 1 }] })).status).toBe(
      401,
    );
  });
});
