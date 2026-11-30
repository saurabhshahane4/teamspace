import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as markActivityRead } from "@/app/api/activity/read/route";
import { DELETE as unmute, PUT as mute } from "@/app/api/channels/[id]/mute/route";
import { DELETE as dndOff, PUT as dndOn } from "@/app/api/me/dnd/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { POST as startDm } from "@/app/api/workspaces/[wsId]/dms/route";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, send, sessionFor } from "./support/http";

const VIKRAM = "a0000000-0000-4000-8000-000000000004";
import { createTestUser } from "./support/users";

// Slice 11 (docs/plans/slice-11.md §3.2) · AC-51 to AC-54 over HTTP: POST /api/activity/read,
// PUT and DELETE /api/channels/:id/mute, PUT and DELETE /api/me/dnd (docs/api.md §3.5a, §3.7), and
// the read functions as signed-in people (the activity feed is `security invoker`). The author is a
// workspace member made for the test, so the posting rate limit of the seed users isn't touched.

const db = createServiceClient(); // test-only: members, messages and audit rows the API doesn't expose
const channels: string[] = [];
let author: { id: string; cookies: string[] };
let priya: string[];
let vikram: string[];
let meera: string[];
let privateId: string;
let publicId: string;
let privateMessage: string;
let publicMessage: string;

async function post(channel: string, body: string, parent: string | null = null) {
  const posted = await db.rpc("post_message", {
    p_actor: author.id,
    p_channel: channel,
    p_parent: parent as unknown as string,
    p_body: body,
    p_client_msg_id: randomUUID(),
  });
  return (posted.data as { message: { id: string } }).message.id;
}

async function makeChannel(visibility: "public" | "private") {
  const created = await createChannel(
    send(
      "POST",
      `/api/workspaces/${ACME}/channels`,
      { name: `nt-${randomUUID().slice(0, 8)}`, visibility },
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
  const user = await createTestUser("notifier");
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (error) throw error;
  author = { id: user.id, cookies: await sessionFor(user.email) };
  [priya, vikram, meera] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("vikram@acme.test"),
    sessionFor("meera@acme.test"),
  ]);

  privateId = await makeChannel("private");
  publicId = await makeChannel("public");
  const member = await db
    .from("channel_member")
    .insert({ channel_id: privateId, user_id: PRIYA, workspace_id: ACME });
  if (member.error) throw member.error;
  privateMessage = await post(privateId, `look <@${PRIYA}>`);
  publicMessage = await post(publicId, "public one");
});

afterAll(async () => {
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
  await db.from("do_not_disturb").delete().eq("user_id", author.id);
});

const muteCall = (method: typeof mute, id: string, cookies: string[]) =>
  method(send("PUT", `/api/channels/${id}/mute`, undefined, { cookies }), params({ id }));
const unmuteCall = (id: string, cookies: string[]) =>
  unmute(send("DELETE", `/api/channels/${id}/mute`, undefined, { cookies }), params({ id }));
const muted = async (user: string, channel: string) => {
  const { data } = await db
    .from("channel_mute")
    .select("channel_id")
    .eq("user_id", user)
    .eq("channel_id", channel);
  return (data ?? []).length === 1;
};
const denials = async (channel: string, actor: string) => {
  const { data } = await db
    .from("audit_event")
    .select("action, outcome, reason, actor_id, channel_id, target_id")
    .eq("action", "channel.mute_denied")
    .eq("channel_id", channel)
    .eq("actor_id", actor);
  return data ?? [];
};

describe("PUT and DELETE /api/channels/:id/mute", () => {
  it("AC-53 c1 · a member mutes, a repeat is idempotent, DELETE unmutes", async () => {
    expect((await muteCall(mute, privateId, priya)).status).toBe(204);
    expect(await muted(PRIYA, privateId)).toBe(true);
    expect((await muteCall(mute, privateId, priya)).status).toBe(204);
    expect(await muted(PRIYA, privateId)).toBe(true);
    expect((await unmuteCall(privateId, priya)).status).toBe(204);
    expect(await muted(PRIYA, privateId)).toBe(false);
    expect((await unmuteCall(privateId, priya)).status).toBe(204);
  });

  it("AC-53 c2 · a signed-out caller gets 401", async () => {
    const response = await muteCall(mute, privateId, []);
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthenticated");
  });

  it("AC-53 c2 · an id that isn't a uuid is 404 channel_not_found", async () => {
    const response = await muteCall(mute, "not-a-uuid", priya);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
  });

  it("AC-53 c2 · a member who only reads a public channel gets 403 not_a_member, audited as denied", async () => {
    const response = await muteCall(mute, publicId, priya);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
    expect(await muted(PRIYA, publicId)).toBe(false);
    expect(await denials(publicId, PRIYA)).toEqual([
      expect.objectContaining({
        action: "channel.mute_denied",
        outcome: "denied",
        reason: "not_a_member",
        target_id: publicId,
      }),
    ]);
  });

  it("AC-53 c2 · a workspace member outside a private channel gets 404 channel_not_found, audited", async () => {
    const response = await muteCall(mute, privateId, vikram);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
    const rows = await denials(privateId, VIKRAM);
    expect(rows).toEqual([
      expect.objectContaining({ outcome: "denied", reason: "channel_not_found" }),
    ]);
  });

  it("AC-53 c2 · a guest outside the channel gets 404 channel_not_found and nothing is stored", async () => {
    const response = await muteCall(mute, privateId, meera);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
    const { count } = await db
      .from("channel_mute")
      .select("*", { count: "exact", head: true })
      .eq("channel_id", privateId);
    expect(count).toBe(0);
  });

  it("AC-53 c3 · a participant mutes a conversation; an admin who isn't one gets 404 and an audit row", async () => {
    const started = await startDm(
      send("POST", `/api/workspaces/${ACME}/dms`, { userIds: [author.id] }, { cookies: priya }),
      params({ wsId: ACME }),
    );
    expect([200, 201]).toContain(started.status);
    const dmId = (await started.json()).id as string;
    expect((await muteCall(mute, dmId, priya)).status).toBe(204);
    expect(await muted(PRIYA, dmId)).toBe(true);

    const arjun = await sessionFor("arjun@acme.test");
    const denied = await muteCall(mute, dmId, arjun);
    expect(denied.status).toBe(404);
    expect((await denied.json()).error.code).toBe("channel_not_found");
    const { count } = await db
      .from("audit_event")
      .select("*", { count: "exact", head: true })
      .eq("action", "channel.mute_denied")
      .eq("channel_id", dmId);
    expect(count).toBe(1);
    await unmuteCall(dmId, priya);
  });

  it("AC-53 c4 · a cross-origin request is refused", async () => {
    const response = await mute(
      send("PUT", `/api/channels/${privateId}/mute`, undefined, {
        cookies: priya,
        headers: { origin: "https://evil.example" },
      }),
      params({ id: privateId }),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_origin");
  });
});

describe("POST /api/activity/read", () => {
  const call = (body: unknown, cookies: string[]) =>
    markActivityRead(send("POST", "/api/activity/read", body, { cookies }));

  it("AC-51 c2 · marks the caller's readable items and ignores the rest, with the same answer", async () => {
    const response = await call({ messageIds: [privateMessage, publicMessage] }, priya);
    expect(response.status).toBe(204);
    const { data } = await db
      .from("activity_read")
      .select("message_id")
      .eq("user_id", PRIYA)
      .in("message_id", [privateMessage, publicMessage]);
    // The private channel's message is Priya's to read; the public one is readable too.
    expect((data ?? []).map((row) => row.message_id).sort()).toEqual(
      [privateMessage, publicMessage].sort(),
    );
    expect((await call({ messageIds: [privateMessage] }, priya)).status).toBe(204); // idempotent
  });

  it("AC-07 c2 · a message in a private channel the caller can't read is ignored, not an error, not recorded", async () => {
    const response = await call({ messageIds: [privateMessage] }, vikram);
    expect(response.status).toBe(204);
    const { count } = await db
      .from("activity_read")
      .select("*", { count: "exact", head: true })
      .eq("message_id", privateMessage)
      .neq("user_id", PRIYA);
    expect(count).toBe(0);
  });

  it("AC-51 c2 · 0 ids, 101 ids, a non-uuid and unknown fields are 400 validation_failed", async () => {
    for (const body of [
      { messageIds: [] },
      { messageIds: Array(101).fill(randomUUID()) },
      { messageIds: ["nope"] },
      { messageIds: [randomUUID()], extra: true },
      {},
    ]) {
      const response = await call(body, priya);
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
  });

  it("AC-51 c2 · a signed-out caller gets 401", async () => {
    expect((await call({ messageIds: [randomUUID()] }, [])).status).toBe(401);
  });
});

describe("the activity feed over PostgREST as signed-in people", () => {
  it("AC-51 c1 · a member sees the mention, an admin outside the channel and a guest see nothing of it", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const asUser = async (email: string) => {
      const client = createClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          auth: { persistSession: false },
        },
      );
      const signed = await client.auth.signInWithPassword({
        email,
        password: "teamspace-local-only",
      });
      if (signed.error) throw signed.error;
      return client;
    };
    const seeing = async (email: string) => {
      const client = await asUser(email);
      const { data, error } = await client.rpc("activity_feed", { ws: ACME, p_limit: 100 });
      if (error) throw error;
      return (data ?? []).map((row) => row.message_id);
    };
    expect(await seeing("priya@acme.test")).toContain(privateMessage);
    expect(await seeing("arjun@acme.test")).not.toContain(privateMessage);
    expect(await seeing("meera@acme.test")).not.toContain(privateMessage);
    const anon = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: { persistSession: false },
      },
    );
    const refused = await anon.rpc("activity_feed", { ws: ACME });
    expect(refused.error).not.toBeNull();
  });
});

describe("PUT and DELETE /api/me/dnd", () => {
  const put = (body: unknown, cookies: string[]) =>
    dndOn(send("PUT", "/api/me/dnd", body, { cookies }));
  const row = async () =>
    (await db.from("do_not_disturb").select("until").eq("user_id", author.id).maybeSingle()).data;

  it("AC-54 c1 · sets an end time, replaces it, and DELETE turns it off", async () => {
    const until = new Date(Date.now() + 30 * 60_000).toISOString();
    const response = await put({ until }, author.cookies);
    expect(response.status).toBe(200);
    expect((await response.json()).until).toBe(until);
    expect(new Date((await row())!.until!).toISOString()).toBe(until);

    const later = new Date(Date.now() + 60 * 60_000).toISOString();
    expect((await put({ until: later }, author.cookies)).status).toBe(200);
    expect(new Date((await row())!.until!).toISOString()).toBe(later);

    const off = await dndOff(send("DELETE", "/api/me/dnd", undefined, { cookies: author.cookies }));
    expect(off.status).toBe(204);
    expect(await row()).toBeNull();
    expect(
      (await dndOff(send("DELETE", "/api/me/dnd", undefined, { cookies: author.cookies }))).status,
    ).toBe(204);
  });

  it("AC-54 c1 · until null is until turned off", async () => {
    const response = await put({ until: null }, author.cookies);
    expect(response.status).toBe(200);
    expect((await response.json()).until).toBeNull();
    expect(await row()).toEqual({ until: null });
  });

  it("AC-54 c1 · a past time, a time more than 72 hours away and a non-time are 400 validation_failed", async () => {
    for (const until of [
      new Date(Date.now() - 60_000).toISOString(),
      new Date(Date.now() + 73 * 3_600_000).toISOString(),
      "tomorrow",
      12345,
    ]) {
      const response = await put({ until }, author.cookies);
      expect(response.status, String(until)).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
    expect((await put({}, author.cookies)).status).toBe(400);
  });

  it("AC-54 c2 · a signed-out caller gets 401, a cross-origin request 403", async () => {
    expect((await put({ until: null }, [])).status).toBe(401);
    const response = await dndOn(
      send(
        "PUT",
        "/api/me/dnd",
        { until: null },
        {
          cookies: author.cookies,
          headers: { origin: "https://evil.example" },
        },
      ),
    );
    expect(response.status).toBe(403);
  });

  it("AC-54 c3 · a teammate reads the mark, a guest who shares no channel with the person doesn't", async () => {
    await put({ until: null }, author.cookies);
    const { createClient } = await import("@supabase/supabase-js");
    const read = async (email: string) => {
      const client = createClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          auth: { persistSession: false },
        },
      );
      const signed = await client.auth.signInWithPassword({
        email,
        password: "teamspace-local-only",
      });
      if (signed.error) throw signed.error;
      const { data } = await client
        .from("do_not_disturb")
        .select("user_id")
        .eq("user_id", author.id);
      return (data ?? []).length;
    };
    expect(await read("vikram@acme.test")).toBe(1);
    expect(await read("meera@acme.test")).toBe(0);
  });
});
