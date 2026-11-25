import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { createServiceClient } from "@/lib/supabase/service";
import { FINANCE, GENERAL, PRIYA, params, post, sessionFor } from "./support/http";

// docs/api.md §3.5 · POST /api/channels/:id/messages. Slice 0 covers AC-13, an early AC-31 guard
// and the not_a_member denial with its audit row (the full AC-14 set is Slice 1).

const db = createServiceClient(); // test-only checks of rows the user can't read (audit_event)
let priya: string[];
let meera: string[];
let vikram: string[];

beforeAll(async () => {
  priya = await sessionFor("priya@acme.test");
  meera = await sessionFor("meera@acme.test");
  vikram = await sessionFor("vikram@acme.test");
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

// docs/api.md §5 · 10 messages per user per 10 s. Under AC-31 because the UI keeps a 429 as
// "Not sent" (docs/plans/slice-2.md Q-S2-3). Vikram posts nowhere else in these files.
describe("POST /api/channels/:id/messages · rate limit", () => {
  const posted: string[] = [];

  // Move this test's messages out of the window so later tests and files aren't limited.
  afterAll(async () => {
    if (posted.length === 0) return;
    const { error } = await db
      .from("message")
      .update({ created_at: new Date(Date.now() - 60_000).toISOString() })
      .in("id", posted);
    if (error) throw error;
  });

  it("AC-31 · the 11th post in 10 s returns 429 rate_limited with retryAfter", async () => {
    let lastClientMsgId = "";
    for (let i = 1; i <= 10; i++) {
      lastClientMsgId = randomUUID();
      const response = await send(
        GENERAL,
        { body: `Burst ${i}`, clientMsgId: lastClientMsgId },
        vikram,
      );
      expect(response.status).toBe(201);
      posted.push((await response.json()).id);
    }

    const clientMsgId = randomUUID();
    const response = await send(GENERAL, { body: "One too many", clientMsgId }, vikram);

    expect(response.status).toBe(429);
    const { error } = await response.json();
    expect(error.code).toBe("rate_limited");
    expect(error.retryAfter).toBeGreaterThanOrEqual(1);
    expect(error.retryAfter).toBeLessThanOrEqual(10);
    const { count } = await db
      .from("message")
      .select("id", { count: "exact", head: true })
      .eq("client_msg_id", clientMsgId);
    expect(count).toBe(0);

    // AC-31: retrying a message that was stored returns it, even inside the limit.
    const retry = await send(GENERAL, { body: "Burst 10", clientMsgId: lastClientMsgId }, vikram);
    expect(retry.status).toBe(200);
    expect((await retry.json()).id).toBe(posted.at(-1));
  });
});
