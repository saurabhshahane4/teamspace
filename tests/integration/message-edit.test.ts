import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { DELETE as deleteMessage, PATCH as editMessage } from "@/app/api/messages/[id]/route";
import { createServiceClient } from "@/lib/supabase/service";
import { GENERAL, PRIYA, params, post, send, sessionFor } from "./support/http";

// docs/api.md §3.5 · PATCH and DELETE /api/messages/:id (AC-18, AC-41, AC-37).
// Slice 2 PR 3, docs/plans/slice-2.md.

const db = createServiceClient(); // test-only checks of rows and columns the API doesn't expose
let priya: string[];
let vikram: string[];
let meera: string[];
const created: string[] = [];

beforeAll(async () => {
  [priya, vikram, meera] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("vikram@acme.test"),
    sessionFor("meera@acme.test"),
  ]);
});

// The messages this file posts must not count towards Priya's rate limit (10 in 10 s) in the
// files that run after it: move them out of the window. created_at isn't change_seq, so no event.
afterAll(async () => {
  if (created.length === 0) return;
  const { error } = await db
    .from("message")
    .update({ created_at: new Date(Date.now() - 60_000).toISOString() })
    .in("id", created);
  if (error) throw error;
});

/**
 * Priya posts a fresh message in #general through the API; returns its id. Waits out the rate
 * limit (docs/api.md §5, 10 per 10 s) instead of failing: on a fast machine this file's posts,
 * plus earlier files', can land inside one window.
 */
async function priyaPosts(body: string): Promise<string> {
  const clientMsgId = randomUUID();
  let response: Response;
  for (;;) {
    response = await postMessage(
      post(`/api/channels/${GENERAL}/messages`, { body, clientMsgId }, { cookies: priya }),
      params({ id: GENERAL }),
    );
    if (response.status !== 429) break;
    const { error } = await response.json();
    await new Promise((resolve) => setTimeout(resolve, (error.retryAfter ?? 1) * 1000));
  }
  expect(response.status).toBe(201);
  const { id } = await response.json();
  created.push(id);
  return id;
}

const patch = (id: string, body: unknown, cookies: string[]) =>
  editMessage(send("PATCH", `/api/messages/${id}`, body, { cookies }), params({ id }));

const remove = (id: string, cookies: string[]) =>
  deleteMessage(send("DELETE", `/api/messages/${id}`, undefined, { cookies }), params({ id }));

async function row(id: string) {
  const { data, error } = await db
    .from("message")
    .select("body, edited_at, deleted_at, change_seq")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

describe("PATCH /api/messages/:id", () => {
  it("AC-18 · PATCH /api/messages/:id as the author returns 200 with editedAt set", async () => {
    const id = await priyaPosts("Standup at 10");
    const before = await row(id);

    const response = await patch(id, { body: "  Standup at 10:30  " }, priya);

    expect(response.status).toBe(200);
    const message = await response.json();
    expect(message).toMatchObject({
      id,
      channelId: GENERAL,
      body: "Standup at 10:30",
      author: { id: PRIYA, displayName: "Priya" },
      deleted: false,
    });
    expect(message.editedAt).not.toBeNull();
    expect(message.changeSeq).toBeGreaterThan(before.change_seq);
    const { count } = await db
      .from("message_revision")
      .select("id", { count: "exact", head: true })
      .eq("message_id", id);
    expect(count).toBe(1);
  });

  it("AC-18 · PATCH as another member returns 403 and changes nothing", async () => {
    const id = await priyaPosts("Only Priya edits this");
    const before = await row(id);

    const response = await patch(id, { body: "Vikram was here" }, vikram);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect(await row(id)).toEqual(before);
  });

  it("AC-41 · PATCH with 4,001 characters returns 413 message_too_long", async () => {
    const id = await priyaPosts("Short for now");
    const before = await row(id);

    const response = await patch(id, { body: "a".repeat(4001) }, priya);

    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("message_too_long");
    expect(await row(id)).toEqual(before);
  });

  it("returns 400 validation_failed for an empty body", async () => {
    const id = await priyaPosts("Not emptied");

    const response = await patch(id, { body: "   " }, priya);

    expect(response.status).toBe(400);
    expect((await response.json()).error.fields).toHaveProperty("body");
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await patch(randomUUID(), { body: "hi" }, []);

    expect(response.status).toBe(401);
  });
});

describe("DELETE /api/messages/:id", () => {
  it("AC-18 · DELETE as the author returns 204; the message then reads deleted with an empty body", async () => {
    const id = await priyaPosts("Posted by mistake");

    const response = await remove(id, priya);

    expect(response.status).toBe(204);
    const after = await row(id);
    expect(after.deleted_at).not.toBeNull();
    expect(after.body).toBe("");
    const { data: revisions } = await db
      .from("message_revision")
      .select("body")
      .eq("message_id", id);
    expect(revisions).toEqual([{ body: "Posted by mistake" }]);
  });

  it("AC-18 · DELETE as another member returns 403", async () => {
    const id = await priyaPosts("Vikram can't delete this");

    const response = await remove(id, vikram);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect((await row(id)).deleted_at).toBeNull();
  });

  it("AC-18 · a second DELETE, or a PATCH of a deleted message, returns 404 message_not_found", async () => {
    const id = await priyaPosts("Gone soon");
    expect((await remove(id, priya)).status).toBe(204);

    const again = await remove(id, priya);
    const edit = await patch(id, { body: "Back?" }, priya);

    expect(again.status).toBe(404);
    expect((await again.json()).error.code).toBe("message_not_found");
    expect(edit.status).toBe(404);
    expect((await edit.json()).error.code).toBe("message_not_found");
  });
});

describe("messages the caller can't read", () => {
  it("AC-18 · PATCH or DELETE of a message in a channel the caller can't read returns 404 message_not_found", async () => {
    // Meera is a guest outside #general: she may not learn the message exists (AC-37).
    const id = await priyaPosts("Members only");
    const before = await row(id);

    const edit = await patch(id, { body: "Guest edit" }, meera);
    const del = await remove(id, meera);

    expect(edit.status).toBe(404);
    expect((await edit.json()).error.code).toBe("message_not_found");
    expect(del.status).toBe(404);
    expect((await del.json()).error.code).toBe("message_not_found");
    expect(await row(id)).toEqual(before);
  });

  it("AC-18 · an unknown id or one that isn't a uuid returns 404 message_not_found", async () => {
    for (const id of [randomUUID(), "not-a-uuid"]) {
      const response = await patch(id, { body: "hi" }, priya);
      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe("message_not_found");
    }
  });
});
