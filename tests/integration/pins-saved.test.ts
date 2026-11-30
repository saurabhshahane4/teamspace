import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE as unpin, PUT as pin } from "@/app/api/messages/[id]/pin/route";
import { DELETE as unsave, PUT as save } from "@/app/api/messages/[id]/saved/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 13 (docs/plans/slice-13.md §3.2) · PUT and DELETE /api/messages/:id/pin and /saved
// (docs/api.md §3.5). AC-60, AC-61. The author is a workspace member made for the test, so the
// posting rate limit of the seed users isn't touched; the channels are the test's own.

const db = createServiceClient(); // test-only: members, messages and audit rows the API doesn't expose
const channels: string[] = [];
let author: { id: string; cookies: string[] };
let priya: string[];
let meera: string[];
let privateId: string;
let publicId: string;
let top: string;
let other: string;
let reply: string;
let inPublic: string;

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
      { name: `ps-${randomUUID().slice(0, 8)}`, visibility },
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
  const user = await createTestUser("pinner");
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
  // Priya is in the private channel; Meera (guest) is in neither.
  const member = await db
    .from("channel_member")
    .insert({ channel_id: privateId, user_id: PRIYA, workspace_id: ACME });
  if (member.error) throw member.error;
  top = await post(privateId, "pin me");
  other = await post(privateId, "and me");
  reply = await post(privateId, "a reply", top);
  inPublic = await post(publicId, "in the open");
});

afterAll(async () => {
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

const call = (
  handler: typeof pin,
  method: "PUT" | "DELETE",
  tail: "pin" | "saved",
  cookies: string[],
  id: string,
) => handler(send(method, `/api/messages/${id}/${tail}`, undefined, { cookies }), params({ id }));
const pins = async (channel = privateId) =>
  ((await db.from("message_pin").select("message_id").eq("channel_id", channel)).data ?? [])
    .map((row) => row.message_id)
    .sort();
const savedBy = async (user: string) =>
  ((await db.from("saved_message").select("message_id").eq("user_id", user)).data ?? [])
    .map((row) => row.message_id)
    .sort();
const code = async (response: Response) => (await response.json()).error.code as string;
const audits = async (action: string, actor: string, channel: string) =>
  (
    await db
      .from("audit_event")
      .select("outcome, reason, target_id, metadata")
      .eq("action", action)
      .eq("actor_id", actor)
      .eq("channel_id", channel)
      .order("occurred_at")
      .order("id")
  ).data ?? [];

describe("PUT and DELETE /api/messages/:id/pin", () => {
  it("AC-60 c1 · a member pins, a second PUT is idempotent, another member unpins, DELETE is idempotent", async () => {
    expect((await call(pin, "PUT", "pin", author.cookies, top)).status).toBe(204);
    expect(await pins()).toEqual([top]);
    expect((await call(pin, "PUT", "pin", author.cookies, top)).status).toBe(204);
    expect(await pins()).toEqual([top]);

    expect((await call(pin, "PUT", "pin", priya, other)).status).toBe(204);
    expect(await pins()).toEqual([top, other].sort());

    // Anyone who can post may unpin, not only who pinned.
    expect((await call(unpin, "DELETE", "pin", priya, top)).status).toBe(204);
    expect((await call(unpin, "DELETE", "pin", author.cookies, other)).status).toBe(204);
    expect((await call(unpin, "DELETE", "pin", author.cookies, other)).status).toBe(204);
    expect(await pins()).toEqual([]);
  });

  it("AC-60 c2 · a guest outside the channel gets 404 message_not_found and the refusal is audited without text", async () => {
    const response = await call(pin, "PUT", "pin", meera, top);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("message_not_found");
    expect(await pins()).toEqual([]);
    const rows = await audits("pin.denied", "a0000000-0000-4000-8000-000000000003", privateId);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.at(-1)).toMatchObject({
      outcome: "denied",
      reason: "message_not_found",
      target_id: top,
    });
    expect(JSON.stringify(rows)).not.toContain("pin me");
  });

  it("AC-60 c2 · someone who can read a public channel without joining it gets 403 not_a_member, audited", async () => {
    const response = await call(pin, "PUT", "pin", priya, inPublic);
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("not_a_member");
    expect(await pins(publicId)).toEqual([]);
    const rows = await audits("pin.denied", PRIYA, publicId);
    expect(rows.at(-1)).toMatchObject({
      outcome: "denied",
      reason: "not_a_member",
      target_id: inPublic,
    });
  });

  it("AC-60 c3 · a thread reply is 400, a deleted message is 404, an unknown or malformed id is 404", async () => {
    const onReply = await call(pin, "PUT", "pin", author.cookies, reply);
    expect(onReply.status).toBe(400);
    expect(await code(onReply)).toBe("validation_failed");

    const gone = await post(privateId, "soon gone");
    const deleted = await db.rpc("delete_message", { p_actor: author.id, p_message: gone });
    expect(deleted.error).toBeNull();
    expect((await call(pin, "PUT", "pin", author.cookies, gone)).status).toBe(404);

    expect((await call(pin, "PUT", "pin", author.cookies, randomUUID())).status).toBe(404);
    const malformed = await call(pin, "PUT", "pin", author.cookies, "not-a-uuid");
    expect(malformed.status).toBe(404);
    expect(await code(malformed)).toBe("message_not_found");
  });

  it("AC-60 c4 · a pin goes when its message is deleted", async () => {
    const mine = await post(privateId, "pinned then deleted");
    expect((await call(pin, "PUT", "pin", author.cookies, mine)).status).toBe(204);
    expect(await pins()).toContain(mine);
    await db.rpc("delete_message", { p_actor: author.id, p_message: mine });
    expect(await pins()).not.toContain(mine);
  });

  it("AC-60 c5 · needs a signed-in person and a same-origin request", async () => {
    expect((await call(pin, "PUT", "pin", [], top)).status).toBe(401);
    const foreign = await pin(
      send("PUT", `/api/messages/${top}/pin`, undefined, {
        cookies: author.cookies,
        headers: { origin: "https://evil.example" },
      }),
      params({ id: top }),
    );
    expect(foreign.status).toBe(403);
    expect(await pins()).toEqual([]);
  });
});

describe("PUT and DELETE /api/messages/:id/saved", () => {
  it("AC-61 c1 · a member saves (idempotent), a reply too, and unsaves (idempotent)", async () => {
    expect((await call(save, "PUT", "saved", priya, top)).status).toBe(204);
    expect((await call(save, "PUT", "saved", priya, top)).status).toBe(204);
    expect((await call(save, "PUT", "saved", priya, reply)).status).toBe(204);
    expect(await savedBy(PRIYA)).toEqual([top, reply].sort());
    expect((await call(unsave, "DELETE", "saved", priya, reply)).status).toBe(204);
    expect((await call(unsave, "DELETE", "saved", priya, reply)).status).toBe(204);
    expect(await savedBy(PRIYA)).toEqual([top]);
  });

  it("AC-61 c2 · previewing a public channel is enough to save from it", async () => {
    expect((await call(save, "PUT", "saved", priya, inPublic)).status).toBe(204);
    expect(await savedBy(PRIYA)).toContain(inPublic);
    await call(unsave, "DELETE", "saved", priya, inPublic);
  });

  it("AC-61 c2 · a guest who can't read the channel gets 404 and a refusal row; nothing is stored", async () => {
    const response = await call(save, "PUT", "saved", meera, top);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("message_not_found");
    expect(await savedBy("a0000000-0000-4000-8000-000000000003")).toEqual([]);
    const rows = await audits("saved.denied", "a0000000-0000-4000-8000-000000000003", privateId);
    expect(rows.at(-1)).toMatchObject({
      outcome: "denied",
      reason: "message_not_found",
      target_id: top,
    });
  });

  it("AC-61 c3 · a person can always remove what they saved, even after losing access (it is hidden meanwhile)", async () => {
    expect(await savedBy(PRIYA)).toEqual([top]);
    await db.from("channel_member").delete().eq("channel_id", privateId).eq("user_id", PRIYA);
    // RLS hides the row from Priya's own reads meanwhile (pgTAP saved_messages.test.sql); unsave still works.
    expect((await call(unsave, "DELETE", "saved", priya, top)).status).toBe(204);
    expect(await savedBy(PRIYA)).toEqual([]);
    await db
      .from("channel_member")
      .insert({ channel_id: privateId, user_id: PRIYA, workspace_id: ACME });
  });

  it("AC-61 c4 · needs a signed-in person; the id must be a message", async () => {
    expect((await call(save, "PUT", "saved", [], top)).status).toBe(401);
    expect((await call(save, "PUT", "saved", priya, randomUUID())).status).toBe(404);
    const malformed = await call(save, "PUT", "saved", priya, "nope");
    expect(malformed.status).toBe(404);
    expect(await code(malformed)).toBe("message_not_found");
  });
});
