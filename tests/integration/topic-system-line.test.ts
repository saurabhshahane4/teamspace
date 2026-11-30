import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PATCH as patchChannel } from "@/app/api/channels/[id]/route";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { PUT as pin } from "@/app/api/messages/[id]/pin/route";
import { PUT as react } from "@/app/api/messages/[id]/reactions/[emoji]/route";
import { PUT as save } from "@/app/api/messages/[id]/saved/route";
import { DELETE as deleteMessage, PATCH as editMessage } from "@/app/api/messages/[id]/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { POST as startDm } from "@/app/api/workspaces/[wsId]/dms/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 13 (docs/plans/slice-13.md §3.2) · AC-64: PATCH /api/channels/:id posts the topic change as
// a system line, and nothing can forge, edit, delete, reply to, react to, pin or save one
// (docs/api.md §3.3, §3.5; Q-S13-14, Q-S13-15, Q-S13-18). The channel is the test's own.

const db = createServiceClient(); // test-only: members, messages and audit rows the API doesn't expose
const MEERA = "a0000000-0000-4000-8000-000000000003";
const channels: string[] = [];
let member: { id: string; cookies: string[] };
let priya: string[];
let meera: string[];
let channelId: string;
let dmId: string;

beforeAll(async () => {
  const user = await createTestUser("topicker");
  const added = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (added.error) throw added.error;
  member = { id: user.id, cookies: await sessionFor(user.email) };
  [priya, meera] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
  ]);
  const created = await createChannel(
    send(
      "POST",
      `/api/workspaces/${ACME}/channels`,
      { name: `tp-${randomUUID().slice(0, 8)}`, visibility: "private" },
      { cookies: member.cookies },
    ),
    params({ wsId: ACME }),
  );
  expect(created.status).toBe(201);
  channelId = (await created.json()).id;
  channels.push(channelId);
  // Meera is a guest invited to this channel; Priya is a member; a second guest isn't in it.
  const people = await db.from("channel_member").insert([
    { channel_id: channelId, user_id: PRIYA, workspace_id: ACME },
    { channel_id: channelId, user_id: MEERA, workspace_id: ACME },
  ]);
  if (people.error) throw people.error;
  const dm = await startDm(
    send("POST", `/api/workspaces/${ACME}/dms`, { userIds: [PRIYA] }, { cookies: member.cookies }),
    params({ wsId: ACME }),
  );
  expect([200, 201]).toContain(dm.status);
  dmId = (await dm.json()).id;
});

afterAll(async () => {
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

const topic = (value: string, cookies: string[], id = channelId) =>
  patchChannel(send("PATCH", `/api/channels/${id}`, { topic: value }, { cookies }), params({ id }));
const lines = async (id = channelId) =>
  (
    await db
      .from("message")
      .select("id, author_id, body, kind, system_text, seq, parent_id")
      .eq("channel_id", id)
      .eq("kind", "system")
      .order("seq")
  ).data ?? [];
const code = async (response: Response) => (await response.json()).error.code as string;
const audits = async (action: string, actor: string, channel: string) =>
  (
    await db
      .from("audit_event")
      .select("outcome, reason, channel_id")
      .eq("action", action)
      .eq("actor_id", actor)
      .eq("channel_id", channel)
      .order("occurred_at")
      .order("id")
  ).data ?? [];

describe("PATCH /api/channels/:id (topic) posts a system line", () => {
  it("AC-64 c1 · a member's change posts one line by them with the new topic and an empty body", async () => {
    const response = await topic("Budgets and invoices", member.cookies);
    expect(response.status).toBe(200);
    expect((await response.json()).topic).toBe("Budgets and invoices");
    const rows = await lines();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      author_id: member.id,
      body: "",
      kind: "system",
      system_text: "Budgets and invoices",
      parent_id: null,
    });
  });

  it("AC-64 c2 · the same text posts nothing; another member's change and a clear each post one", async () => {
    expect((await topic("Budgets and invoices", member.cookies)).status).toBe(200);
    expect(await lines()).toHaveLength(1);
    expect((await topic("Q4 planning", priya)).status).toBe(200);
    expect((await topic("", member.cookies)).status).toBe(200);
    const rows = await lines();
    expect(rows.map((row) => row.system_text)).toEqual(["Budgets and invoices", "Q4 planning", ""]);
    expect(rows[1].author_id).toBe(PRIYA);
    expect((await topic("", member.cookies)).status).toBe(200);
    expect(await lines()).toHaveLength(3);
  });

  it("AC-64 c3 · 250 characters are fine, 251 are 400 with no line", async () => {
    const before = (await lines()).length;
    const tooLong = await topic("t".repeat(251), member.cookies);
    expect(tooLong.status).toBe(400);
    expect(await code(tooLong)).toBe("validation_failed");
    expect(await lines()).toHaveLength(before);
    expect((await topic("t".repeat(250), member.cookies)).status).toBe(200);
    expect(await lines()).toHaveLength(before + 1);
  });

  it("AC-64 c4 · a guest can't edit the topic: 403 forbidden_role, audited, no line", async () => {
    const before = (await lines()).length;
    const response = await topic("guest was here", meera);
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("forbidden_role");
    expect(await lines()).toHaveLength(before);
    const rows = await audits("channel.topic_denied", MEERA, channelId);
    expect(rows.at(-1)).toMatchObject({ outcome: "denied", reason: "forbidden_role" });
    const stored = await db.from("channel").select("topic").eq("id", channelId).single();
    expect(stored.data?.topic).not.toBe("guest was here");
  });

  it("AC-64 c4 · someone who isn't in the channel: an uninvited guest or admin outsider gets 404, a member of the workspace who can read it 403", async () => {
    // A public channel Priya can read but isn't in.
    const created = await createChannel(
      send(
        "POST",
        `/api/workspaces/${ACME}/channels`,
        { name: `tp-${randomUUID().slice(0, 8)}`, visibility: "public" },
        { cookies: member.cookies },
      ),
      params({ wsId: ACME }),
    );
    const publicId = (await created.json()).id as string;
    channels.push(publicId);
    const refused = await topic("not mine", priya, publicId);
    expect(refused.status).toBe(403);
    expect(await code(refused)).toBe("not_a_member");
    expect((await audits("channel.topic_denied", PRIYA, publicId)).at(-1)).toMatchObject({
      outcome: "denied",
      reason: "not_a_member",
    });
    expect(await lines(publicId)).toHaveLength(0);

    // Meera is a guest and not in the public channel: she can't learn it exists.
    const hidden = await topic("not mine", meera, publicId);
    expect(hidden.status).toBe(404);
    expect(await code(hidden)).toBe("channel_not_found");
  });

  it("AC-45 c3 · a direct message has no topic: 403, no line", async () => {
    const response = await topic("a topic", member.cookies, dmId);
    expect(response.status).toBe(403);
    expect(await lines(dmId)).toHaveLength(0);
  });
});

describe("a system line can't be forged or changed", () => {
  let line: string;

  beforeAll(async () => {
    expect((await topic("Roadmap", member.cookies)).status).toBe(200);
    line = (await lines()).at(-1)!.id;
  });

  const post = (body: unknown, cookies = member.cookies) =>
    postMessage(
      send("POST", `/api/channels/${channelId}/messages`, body, { cookies }),
      params({ id: channelId }),
    );

  it("AC-64 c5 · the post route has no way to say system: extra keys are 400 and a plain post is a user message", async () => {
    for (const extra of [
      { kind: "system" },
      { system: true },
      { systemText: "x" },
      { system_text: "x" },
    ]) {
      const response = await post({ body: "I set the topic", clientMsgId: randomUUID(), ...extra });
      expect(response.status, JSON.stringify(extra)).toBe(400);
    }
    const plain = await post({
      body: "Priya set the topic to “free pizza”",
      clientMsgId: randomUUID(),
    });
    expect(plain.status).toBe(201);
    const posted = await db
      .from("message")
      .select("kind, system_text")
      .eq("id", (await plain.json()).id)
      .single();
    expect(posted.data).toEqual({ kind: "user", system_text: null });
  });

  it("AC-64 c5 · the author can't edit or delete it (403 forbidden_role); nobody else can either", async () => {
    for (const cookies of [member.cookies, priya]) {
      const edited = await editMessage(
        send("PATCH", `/api/messages/${line}`, { body: "hacked" }, { cookies }),
        params({ id: line }),
      );
      expect(edited.status).toBe(403);
      const removed = await deleteMessage(
        send("DELETE", `/api/messages/${line}`, undefined, { cookies }),
        params({ id: line }),
      );
      expect(removed.status).toBe(403);
    }
    const stored = await db.from("message").select("body, deleted_at").eq("id", line).single();
    expect(stored.data).toEqual({ body: "", deleted_at: null });
  });

  it("AC-64 c5 · it can't be replied to (422), reacted to, pinned or saved (404)", async () => {
    const reply = await post({ body: "re: topic", clientMsgId: randomUUID(), parentId: line });
    expect(reply.status).toBe(422);
    expect(await code(reply)).toBe("invalid_parent");
    const reacted = await react(
      send("PUT", `/api/messages/${line}/reactions/${encodeURIComponent("👍")}`, undefined, {
        cookies: member.cookies,
      }),
      params({ id: line, emoji: encodeURIComponent("👍") }),
    );
    expect(reacted.status).toBe(404);
    const pinned = await pin(
      send("PUT", `/api/messages/${line}/pin`, undefined, { cookies: member.cookies }),
      params({ id: line }),
    );
    expect(pinned.status).toBe(404);
    const saved = await save(
      send("PUT", `/api/messages/${line}/saved`, undefined, { cookies: member.cookies }),
      params({ id: line }),
    );
    expect(saved.status).toBe(404);
  });
});
