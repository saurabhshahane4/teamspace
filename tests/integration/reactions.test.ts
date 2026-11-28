import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DELETE as removeReaction,
  PUT as addReaction,
} from "@/app/api/messages/[id]/reactions/[emoji]/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 8 (docs/plans/slice-8.md §3.2) · PUT and DELETE /api/messages/:id/reactions/:emoji
// (docs/api.md §3.5). AC-46. The author is a workspace member made for the test, so the posting
// rate limit of the seed users isn't touched; the channel is the test's own and private.

const db = createServiceClient(); // test-only: members, messages and audit rows the API doesn't expose
const channels: string[] = [];
let author: { id: string; cookies: string[] };
let priya: string[];
let meera: string[];
let channelId: string;
let messageId: string;

beforeAll(async () => {
  const user = await createTestUser("reactor");
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (error) throw error;
  author = { id: user.id, cookies: await sessionFor(user.email) };
  [priya, meera] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
  ]);

  const created = await createChannel(
    send(
      "POST",
      `/api/workspaces/${ACME}/channels`,
      { name: `rx-${randomUUID().slice(0, 8)}`, visibility: "private" },
      { cookies: author.cookies },
    ),
    params({ wsId: ACME }),
  );
  expect(created.status).toBe(201);
  channelId = (await created.json()).id;
  channels.push(channelId);
  // Priya is a member of the channel; Meera (a guest) is not.
  const member = await db
    .from("channel_member")
    .insert({ channel_id: channelId, user_id: PRIYA, workspace_id: ACME });
  if (member.error) throw member.error;
  const posted = await db.rpc("post_message", {
    p_actor: author.id,
    p_channel: channelId,
    p_parent: null as unknown as string,
    p_body: "react to this",
    p_client_msg_id: randomUUID(),
  });
  messageId = (posted.data as { message: { id: string } }).message.id;
});

afterAll(async () => {
  // Under the 200-channel cap for the next file.
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

const path = (message: string, emoji: string) =>
  `/api/messages/${message}/reactions/${encodeURIComponent(emoji)}`;
const put = (emoji: string, cookies: string[], message = messageId) =>
  addReaction(
    send("PUT", path(message, emoji), undefined, { cookies }),
    params({ id: message, emoji: encodeURIComponent(emoji) }),
  );
const del = (emoji: string, cookies: string[], message = messageId) =>
  removeReaction(
    send("DELETE", path(message, emoji), undefined, { cookies }),
    params({ id: message, emoji: encodeURIComponent(emoji) }),
  );
const rows = async (emoji: string) => {
  const { data } = await db
    .from("reaction")
    .select("user_id")
    .eq("message_id", messageId)
    .eq("emoji", emoji);
  return (data ?? []).map((row) => row.user_id).sort();
};

describe("PUT and DELETE /api/messages/:id/reactions/:emoji", () => {
  it("AC-46 · PUT adds a reaction, a second PUT is idempotent, DELETE removes it", async () => {
    expect((await put("👍", priya)).status).toBe(204);
    expect(await rows("👍")).toEqual([PRIYA]);

    expect((await put("👍", priya)).status).toBe(204);
    expect(await rows("👍")).toEqual([PRIYA]);

    expect((await put("👍", author.cookies)).status).toBe(204);
    expect(await rows("👍")).toEqual([author.id, PRIYA].sort());

    expect((await del("👍", priya)).status).toBe(204);
    expect(await rows("👍")).toEqual([author.id]);
    // Removing what isn't there is fine too.
    expect((await del("👍", priya)).status).toBe(204);
    expect(await rows("👍")).toEqual([author.id]);
  });

  it("AC-46 · skin tones, flags and keycaps are one emoji each", async () => {
    for (const emoji of ["👍🏽", "🇮🇳", "1️⃣", "👩‍💻"])
      expect((await put(emoji, priya)).status).toBe(204);
    expect((await put("👍🏽", priya)).status).toBe(204);
  });

  it("AC-46 · text that isn't one emoji gets 400 validation_failed", async () => {
    for (const bad of ["a", "ab", "👍👍", "<b>", "1", "👍 ", "x".repeat(40)]) {
      const response = await put(bad, priya);
      expect(response.status, bad).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
  });

  it("AC-46 · a signed-out caller gets 401", async () => {
    const response = await put("👍", []);
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthenticated");
  });

  it("AC-46 · a workspace member outside the private channel gets 404 message_not_found", async () => {
    // Vikram is in Acme but not in this channel; the channel is private, so he can't read it.
    const vikram = await sessionFor("vikram@acme.test");
    const response = await put("🎉", vikram);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("message_not_found");
    expect(await rows("🎉")).toEqual([]);
  });

  it("AC-46 · a guest outside the channel gets 404 message_not_found", async () => {
    const response = await put("🎉", meera);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("message_not_found");
    const removal = await del("🎉", meera);
    expect(removal.status).toBe(404);
  });

  it("AC-46 · a member who only reads a public channel gets 403 not_a_member, audited as denied", async () => {
    const response = await createChannel(
      send(
        "POST",
        `/api/workspaces/${ACME}/channels`,
        { name: `rx-${randomUUID().slice(0, 8)}`, visibility: "public" },
        { cookies: author.cookies },
      ),
      params({ wsId: ACME }),
    );
    const publicId = (await response.json()).id as string;
    channels.push(publicId);
    const posted = await db.rpc("post_message", {
      p_actor: author.id,
      p_channel: publicId,
      p_parent: null as unknown as string,
      p_body: "public one",
      p_client_msg_id: randomUUID(),
    });
    const publicMessage = (posted.data as { message: { id: string } }).message.id;

    const denied = await put("👍", priya, publicMessage);
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("not_a_member");
    const { data } = await db
      .from("audit_event")
      .select("action, outcome, reason, actor_id, channel_id, target_id")
      .eq("action", "reaction.denied")
      .eq("channel_id", publicId);
    expect(data).toEqual([
      expect.objectContaining({
        action: "reaction.denied",
        outcome: "denied",
        reason: "not_a_member",
        actor_id: PRIYA,
        target_id: publicMessage,
      }),
    ]);
    const { count } = await db
      .from("reaction")
      .select("*", { count: "exact", head: true })
      .eq("message_id", publicMessage);
    expect(count).toBe(0);
  });

  it("AC-46 · a deleted message and an unknown id get 404 message_not_found", async () => {
    const posted = await db.rpc("post_message", {
      p_actor: author.id,
      p_channel: channelId,
      p_parent: null as unknown as string,
      p_body: "soon gone",
      p_client_msg_id: randomUUID(),
    });
    const gone = (posted.data as { message: { id: string } }).message.id;
    await db.rpc("delete_message", { p_actor: author.id, p_message: gone });
    expect((await put("👍", author.cookies, gone)).status).toBe(404);
    expect((await put("👍", author.cookies, randomUUID())).status).toBe(404);
    expect((await put("👍", author.cookies, "not-a-uuid")).status).toBe(404);
  });

  it("AC-46 · the 21st distinct emoji gets 409 limit_reached, and an existing one still works", async () => {
    const posted = await db.rpc("post_message", {
      p_actor: author.id,
      p_channel: channelId,
      p_parent: null as unknown as string,
      p_body: "many reactions",
      p_client_msg_id: randomUUID(),
    });
    const busy = (posted.data as { message: { id: string } }).message.id;
    const emoji = Array.from({ length: 20 }, (_, i) => String.fromCodePoint(0x1f600 + i));
    for (const e of emoji) expect((await put(e, author.cookies, busy)).status).toBe(204);

    const over = await put(String.fromCodePoint(0x1f600 + 20), author.cookies, busy);
    expect(over.status).toBe(409);
    expect((await over.json()).error.code).toBe("limit_reached");
    expect((await put(emoji[0], priya, busy)).status).toBe(204);
  });
});
