import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE as cancelReminder } from "@/app/api/reminders/[id]/route";
import { POST as readReminders } from "@/app/api/reminders/read/route";
import { POST as setReminder } from "@/app/api/reminders/route";
import { DELETE as deleteScheduled, PATCH as patchScheduled } from "@/app/api/scheduled/[id]/route";
import { POST as sendNow } from "@/app/api/scheduled/[id]/send/route";
import { POST as schedule } from "@/app/api/scheduled/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, FINANCE, GENERAL, PRIYA, params, post, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 19 (docs/plans/slice-19.md §3.4) · /api/scheduled and /api/reminders (docs/api.md §3.5e).
// AC-93, AC-94. The author is a workspace member made for the test, so the seed users' posting
// rate limit isn't touched. The timer is called directly (`run_timers`), never waited for.

const db = createServiceClient(); // test-only: rows, messages and audit rows the API doesn't expose
const MEERA = "a0000000-0000-4000-8000-000000000003";
const channels: string[] = [];
let author: { id: string; cookies: string[] };
let priya: string[];
let meera: string[];
let room: string;

const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();
const code = async (response: Response) => (await response.json()).error.code as string;
const audits = async (action: string, actor: string) =>
  (
    await db
      .from("audit_event")
      .select("outcome, reason, target_id, metadata")
      .eq("action", action)
      .eq("actor_id", actor)
      .order("occurred_at")
      .order("id")
  ).data ?? [];

function scheduleAs(cookies: string[], body: Record<string, unknown>) {
  return schedule(
    post(
      "/api/scheduled",
      { body: "hello later", sendAt: inAnHour(), requestId: randomUUID(), ...body },
      { cookies },
    ),
  );
}

beforeAll(async () => {
  const user = await createTestUser("timers");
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
    post(
      `/api/workspaces/${ACME}/channels`,
      { name: `tm-${randomUUID().slice(0, 8)}`, visibility: "private" },
      { cookies: author.cookies },
    ),
    params({ wsId: ACME }),
  );
  expect(created.status).toBe(201);
  room = (await created.json()).id as string;
  channels.push(room);
});

afterAll(async () => {
  await db.from("scheduled_message").delete().eq("author_id", author.id);
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

describe("POST /api/scheduled", () => {
  it("AC-93 c1 · 401 when signed out", async () => {
    const response = await scheduleAs([], { channelId: room });
    expect(response.status).toBe(401);
  });

  it("AC-93 c1 · 400 for a time in the past, more than 120 days ahead, or an empty message", async () => {
    for (const body of [
      { channelId: room, sendAt: new Date(Date.now() - 60_000).toISOString() },
      { channelId: room, sendAt: new Date(Date.now() + 121 * 86_400_000).toISOString() },
      { channelId: room, body: "   " },
    ]) {
      const response = await scheduleAs(author.cookies, body);
      expect(response.status).toBe(400);
      expect(await code(response)).toBe("validation_failed");
    }
  });

  it("AC-93 c1 · 201 for the author's channel, and 200 with the same row when the request repeats", async () => {
    const requestId = randomUUID();
    const first = await scheduleAs(author.cookies, { channelId: room, requestId });
    expect(first.status).toBe(201);
    const made = await first.json();
    expect(made).toMatchObject({ channelId: room, body: "hello later", status: "pending" });
    const again = await scheduleAs(author.cookies, { channelId: room, requestId });
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe(made.id);
  });

  it("AC-14 c2 · 403 not_a_member for a private channel the caller isn't in, audited, nothing stored", async () => {
    const response = await scheduleAs(priya, { channelId: FINANCE, body: "finance later" });
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("not_a_member");
    const rows = await audits("scheduled.denied", PRIYA);
    expect(rows.at(-1)).toMatchObject({
      outcome: "denied",
      reason: "not_a_member",
      target_id: FINANCE,
    });
    expect(JSON.stringify(rows)).not.toContain("finance later");
    const stored = await db
      .from("scheduled_message")
      .select("id")
      .eq("author_id", PRIYA)
      .eq("body", "finance later");
    expect(stored.data).toEqual([]);
  });

  it("AC-37 c1 · 404 channel_not_found for a guest outside #general, audited", async () => {
    const response = await scheduleAs(meera, { channelId: GENERAL });
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
    expect((await audits("scheduled.denied", MEERA)).at(-1)).toMatchObject({
      reason: "channel_not_found",
    });
  });
});

describe("PATCH, DELETE and send /api/scheduled/:id", () => {
  it("AC-93 c5 · someone else gets 404 scheduled_not_found for every action, audited", async () => {
    const made = await (await scheduleAs(author.cookies, { channelId: room })).json();
    const path = `/api/scheduled/${made.id}`;
    const responses = [
      await patchScheduled(
        send("PATCH", path, { body: "hijack" }, { cookies: priya }),
        params({ id: made.id }),
      ),
      await deleteScheduled(
        send("DELETE", path, undefined, { cookies: priya }),
        params({ id: made.id }),
      ),
      await sendNow(post(`${path}/send`, undefined, { cookies: priya }), params({ id: made.id })),
    ];
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(await code(response)).toBe("scheduled_not_found");
    }
    const rows = (await audits("scheduled.denied", PRIYA)).filter(
      (row) => row.target_id === made.id,
    );
    expect(rows.map((row) => (row.metadata as { operation: string }).operation).sort()).toEqual([
      "delete",
      "edit",
      "send",
    ]);
  });

  it("AC-93 c5 · the author edits, reschedules, sends now (201, then 200), and then can't edit (409)", async () => {
    const made = await (await scheduleAs(author.cookies, { channelId: room })).json();
    const path = `/api/scheduled/${made.id}`;
    const edited = await patchScheduled(
      send("PATCH", path, { body: "edited text" }, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(edited.status).toBe(200);
    expect((await edited.json()).body).toBe("edited text");
    const later = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const moved = await patchScheduled(
      send("PATCH", path, { sendAt: later }, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(Date.parse((await moved.json()).sendAt)).toBe(Date.parse(later));

    const sent = await sendNow(
      post(`${path}/send`, undefined, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(sent.status).toBe(201);
    const message = await sent.json();
    expect(message).toMatchObject({
      channelId: room,
      body: "edited text",
      author: { id: author.id },
    });
    const again = await sendNow(
      post(`${path}/send`, undefined, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe(message.id);

    const late = await patchScheduled(
      send("PATCH", path, { body: "too late" }, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(late.status).toBe(409);
    expect(await code(late)).toBe("scheduled_not_pending");
  });

  it("AC-93 c4 · send now after losing access: 403, marked Not sent, audited", async () => {
    const owner = await createTestUser("timers-owner");
    await db
      .from("workspace_member")
      .insert({ workspace_id: ACME, user_id: owner.id, role: "member" });
    const ownerCookies = await sessionFor(owner.email);
    const created = await createChannel(
      post(
        `/api/workspaces/${ACME}/channels`,
        { name: `tl-${randomUUID().slice(0, 8)}`, visibility: "private" },
        { cookies: ownerCookies },
      ),
      params({ wsId: ACME }),
    );
    const other = (await created.json()).id as string;
    channels.push(other);
    await db
      .from("channel_member")
      .insert({ channel_id: other, user_id: author.id, workspace_id: ACME });
    const made = await (
      await scheduleAs(author.cookies, { channelId: other, body: "after removal" })
    ).json();
    await db.from("channel_member").delete().eq("channel_id", other).eq("user_id", author.id);

    const response = await sendNow(
      post(`/api/scheduled/${made.id}/send`, undefined, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("not_a_member");
    const row = await db
      .from("scheduled_message")
      .select("status, failure_code")
      .eq("id", made.id)
      .single();
    expect(row.data).toEqual({ status: "failed", failure_code: "not_a_member" });
    expect(
      (await db.from("message").select("id").eq("channel_id", other).eq("body", "after removal"))
        .data,
    ).toEqual([]);
    expect((await audits("scheduled.denied", author.id)).at(-1)).toMatchObject({
      reason: "not_a_member",
      target_id: made.id,
    });

    const removed = await deleteScheduled(
      send("DELETE", `/api/scheduled/${made.id}`, undefined, { cookies: author.cookies }),
      params({ id: made.id }),
    );
    expect(removed.status).toBe(204);
  });
});

describe("the timer (run_timers)", () => {
  it("AC-93 c3 · two overlapping runs post a due message exactly once, as its author", async () => {
    const requestId = randomUUID();
    const body = `overlap ${randomUUID()}`;
    const inserted = await db
      .from("scheduled_message")
      .insert({
        author_id: author.id,
        workspace_id: ACME,
        channel_id: room,
        body,
        request_id: requestId,
        send_at: new Date(Date.now() - 1000).toISOString(),
      })
      .select("id")
      .single();
    if (inserted.error) throw inserted.error;
    const runs = await Promise.all([
      db.rpc("run_timers"),
      db.rpc("run_timers"),
      db.rpc("run_timers"),
    ]);
    for (const run of runs) expect(run.error).toBeNull();
    const posted = await db
      .from("message")
      .select("id, author_id")
      .eq("channel_id", room)
      .eq("body", body);
    expect(posted.data).toHaveLength(1);
    expect(posted.data![0].author_id).toBe(author.id);
    const row = await db
      .from("scheduled_message")
      .select("status, message_id")
      .eq("id", inserted.data.id)
      .single();
    expect(row.data).toEqual({ status: "sent", message_id: posted.data![0].id });
  });
});

describe("/api/reminders", () => {
  let message: string;
  beforeAll(async () => {
    const posted = await db.rpc("post_message", {
      p_actor: author.id,
      p_channel: room,
      p_parent: null as unknown as string,
      p_body: "remind me of this",
      p_client_msg_id: randomUUID(),
    });
    message = (posted.data as { message: { id: string } }).message.id;
  });
  const remind = (cookies: string[], body: Record<string, unknown>) =>
    setReminder(post("/api/reminders", { remindAt: inAnHour(), ...body }, { cookies }));

  it("AC-94 c1 · 401 signed out, 400 for a past time", async () => {
    expect((await remind([], { messageId: message })).status).toBe(401);
    const past = await remind(author.cookies, {
      messageId: message,
      remindAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(past.status).toBe(400);
  });

  it("AC-94 c1 · 201 for a readable message; again moves it (200)", async () => {
    const first = await remind(author.cookies, { messageId: message });
    expect(first.status).toBe(201);
    const again = await remind(author.cookies, { messageId: message });
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe((await first.json()).id);
  });

  it("AC-37 c1 · 404 message_not_found for a message the caller can't read, audited without text", async () => {
    const response = await remind(priya, { messageId: message });
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("message_not_found");
    const rows = await audits("reminder.denied", PRIYA);
    expect(rows.at(-1)).toMatchObject({ reason: "message_not_found", target_id: message });
    expect(JSON.stringify(rows)).not.toContain("remind me of this");
  });

  it("AC-94 c3 · it fires into Activity; reading it is 204; cancelling is 204 and idempotent", async () => {
    const row = await db
      .from("reminder")
      .select("id")
      .eq("user_id", author.id)
      .eq("message_id", message)
      .single();
    await db
      .from("reminder")
      .update({ remind_at: new Date(Date.now() - 1000).toISOString() })
      .eq("id", row.data!.id);
    await db.rpc("run_timers");
    const fired = await db.from("reminder").select("status").eq("id", row.data!.id).single();
    expect(fired.data?.status).toBe("fired");
    expect(
      (
        await readReminders(
          post("/api/reminders/read", { reminderIds: [row.data!.id] }, { cookies: author.cookies }),
        )
      ).status,
    ).toBe(204);
    const read = await db.from("reminder").select("read_at").eq("id", row.data!.id).single();
    expect(read.data?.read_at).not.toBeNull();
    for (let n = 0; n < 2; n++) {
      const cancelled = await cancelReminder(
        send("DELETE", `/api/reminders/${row.data!.id}`, undefined, { cookies: author.cookies }),
        params({ id: row.data!.id }),
      );
      expect(cancelled.status).toBe(204);
    }
  });
});
