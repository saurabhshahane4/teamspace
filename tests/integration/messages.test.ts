import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { createServiceClient } from "@/lib/supabase/service";
import { FINANCE, GENERAL, PRIYA, params, post, sessionFor } from "./support/http";

// docs/api.md §3.5 · POST /api/channels/:id/messages. Slice 0 covers AC-13, an early AC-31 guard
// and the not_a_member denial with its audit row (the full AC-14 set is Slice 1).

const db = createServiceClient(); // test-only checks of rows the user can't read (audit_event)
let priya: string[];
let meera: string[];

beforeAll(async () => {
  priya = await sessionFor("priya@acme.test");
  meera = await sessionFor("meera@acme.test");
});

function send(channelId: string, body: unknown, cookies: string[]) {
  return postMessage(
    post(`/api/channels/${channelId}/messages`, body, { cookies }),
    params({ id: channelId }),
  );
}

describe("POST /api/channels/:id/messages", () => {
  it("AC-13 · stores author, channel and timestamp", async () => {
    const clientMsgId = randomUUID();
    const before = Date.now();

    const response = await send(
      GENERAL,
      { body: "  Quarterly numbers are in  ", clientMsgId },
      priya,
    );

    expect(response.status).toBe(201);
    const message = await response.json();
    expect(message).toMatchObject({
      channelId: GENERAL,
      parentId: null,
      body: "Quarterly numbers are in",
      author: { id: PRIYA, displayName: "Priya", role: "member" },
      clientMsgId,
      deleted: false,
      mentions: [],
    });
    expect(Math.abs(Date.parse(message.createdAt) - before)).toBeLessThan(60_000);

    const { data: row } = await db
      .from("message")
      .select("author_id, channel_id, created_at")
      .eq("id", message.id)
      .single();
    expect(row).toMatchObject({ author_id: PRIYA, channel_id: GENERAL });
  });

  it("AC-31 · repeated clientMsgId returns the same message", async () => {
    const clientMsgId = randomUUID();

    const first = await send(GENERAL, { body: "Sent once", clientMsgId }, priya);
    const second = await send(GENERAL, { body: "Sent once", clientMsgId }, priya);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((await second.json()).id).toBe((await first.json()).id);
    const { count } = await db
      .from("message")
      .select("id", { count: "exact", head: true })
      .eq("client_msg_id", clientMsgId);
    expect(count).toBe(1);
  });

  it("returns 403 not_a_member and writes one audit row", async () => {
    const clientMsgId = randomUUID();

    const response = await send(FINANCE, { body: "Can I see the budget?", clientMsgId }, priya);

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
      target_type: "channel",
      target_id: FINANCE,
      reason: "not_a_member",
    });
    const { count } = await db
      .from("message")
      .select("id", { count: "exact", head: true })
      .eq("client_msg_id", clientMsgId);
    expect(count).toBe(0);
  });

  it("returns 404 channel_not_found to a guest who isn't in the channel", async () => {
    const response = await send(GENERAL, { body: "Hello?", clientMsgId: randomUUID() }, meera);

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await send(GENERAL, { body: "Hi", clientMsgId: randomUUID() }, []);

    expect(response.status).toBe(401);
  });

  it("returns 400 validation_failed for an empty body", async () => {
    const response = await send(GENERAL, { body: "   ", clientMsgId: randomUUID() }, priya);

    expect(response.status).toBe(400);
    expect((await response.json()).error.fields).toHaveProperty("body");
  });
});
