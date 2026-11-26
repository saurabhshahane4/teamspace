import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GET as getChannel, PATCH as patchChannel } from "@/app/api/channels/[id]/route";
import { POST as joinChannel } from "@/app/api/channels/[id]/join/route";
import { POST as leaveChannel } from "@/app/api/channels/[id]/leave/route";
import { POST as addMember } from "@/app/api/channels/[id]/members/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { createServiceClient } from "@/lib/supabase/service";
import {
  ACME,
  APP_URL,
  FINANCE,
  GENERAL,
  PRIYA,
  params,
  post,
  send,
  sessionFor,
} from "./support/http";

// Slice 3 · channels (docs/plans/slice-3.md PR 3; docs/api.md §3.3).
// POST /api/workspaces/:wsId/channels, PATCH /api/channels/:id, and the remaining AC-06, AC-08,
// AC-10 cases at the API.

const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const PROJECT_X = "c0000000-0000-4000-8000-000000000003";

const db = createServiceClient(); // test-only: checking rows and restoring seed state
const created: string[] = [];
let priya: string[];
let meera: string[];
let vikram: string[];
let generalTopic: string | null = null;

beforeAll(async () => {
  [priya, meera, vikram] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
    sessionFor("vikram@acme.test"),
  ]);
  const { data } = await db.from("channel").select("topic").eq("id", GENERAL).single();
  generalTopic = data?.topic ?? null;
});

// Put the seed state back after each test; created channels are marked deleted at the end so
// reruns stay under the 200-channel cap.
afterEach(async () => {
  await db.from("channel_member").delete().eq("channel_id", PROJECT_X).eq("user_id", VIKRAM);
  await db
    .from("channel_member")
    .upsert(
      { channel_id: GENERAL, user_id: PRIYA, workspace_id: ACME },
      { onConflict: "channel_id,user_id", ignoreDuplicates: true },
    );
  await db.from("channel").update({ topic: generalTopic }).eq("id", GENERAL);
});

afterAll(async () => {
  if (created.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", created);
});

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

async function create(cookies: string[], body: unknown) {
  const response = await createChannel(
    post(`/api/workspaces/${ACME}/channels`, body, { cookies }),
    params({ wsId: ACME }),
  );
  if (response.status === 201) {
    const json = await response.clone().json();
    created.push(json.id);
  }
  return response;
}

const patch = (channelId: string, body: unknown, cookies: string[]) =>
  patchChannel(
    send("PATCH", `/api/channels/${channelId}`, body, { cookies }),
    params({ id: channelId }),
  );

function get(channelId: string, cookies: string[]) {
  const request = new NextRequest(new URL(`/api/channels/${channelId}`, APP_URL), {
    headers: { cookie: cookies.join("; ") },
  });
  return getChannel(request, params({ id: channelId }));
}

const add = (channelId: string, userId: string, cookies: string[]) =>
  addMember(
    post(`/api/channels/${channelId}/members`, { userId }, { cookies }),
    params({ id: channelId }),
  );

const leave = (channelId: string, cookies: string[]) =>
  leaveChannel(
    post(`/api/channels/${channelId}/leave`, undefined, { cookies }),
    params({ id: channelId }),
  );

const join = (channelId: string, cookies: string[]) =>
  joinChannel(
    post(`/api/channels/${channelId}/join`, undefined, { cookies }),
    params({ id: channelId }),
  );

async function errorCode(response: Response) {
  return (await response.json()).error.code;
}

describe("POST /api/workspaces/:wsId/channels", () => {
  it("AC-05 · as Priya returns 201 and Priya is a member", async () => {
    const name = unique("ac05");
    const response = await create(priya, { name, visibility: "private", topic: "Launch plans" });

    expect(response.status).toBe(201);
    const channel = await response.json();
    expect(channel).toMatchObject({
      name,
      visibility: "private",
      membership: "member",
      topic: "Launch plans",
      memberCount: 1,
    });
    const { data } = await db.from("channel_member").select("user_id").eq("channel_id", channel.id);
    expect(data).toEqual([{ user_id: PRIYA }]);
  });

  it("AC-05 · as Meera (guest) returns 403 forbidden_role and creates nothing", async () => {
    const name = unique("guest");
    const response = await create(meera, { name, visibility: "public" });

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("forbidden_role");
    const { count } = await db
      .from("channel")
      .select("id", { count: "exact", head: true })
      .eq("name", name);
    expect(count).toBe(0);
  });

  it('AC-35 · "General" returns 409 channel_name_taken', async () => {
    const response = await create(priya, { name: "General", visibility: "public" });

    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("channel_name_taken");
  });

  it('AC-35 · "my channel" returns 400 validation_failed with fields.name', async () => {
    const response = await create(priya, { name: "my channel", visibility: "public" });

    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("validation_failed");
    expect(error.fields).toHaveProperty("name");
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await create([], { name: unique("anon"), visibility: "public" });
    expect(response.status).toBe(401);
  });
});

describe("PATCH /api/channels/:id", () => {
  it("AC-11 · as a member sets the topic; GET shows topic and memberCount", async () => {
    const response = await patch(GENERAL, { topic: "Company-wide news" }, priya);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: GENERAL, topic: "Company-wide news" });
    const view = await (await get(GENERAL, vikram)).json();
    expect(view.topic).toBe("Company-wide news");
    expect(view.memberCount).toBeGreaterThan(0);
  });

  it("AC-11 · as Priya on #finance returns 403 not_a_member", async () => {
    const response = await patch(FINANCE, { topic: "x" }, priya);

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("not_a_member");
  });

  it("AC-37 · as Meera on #general returns 404 channel_not_found", async () => {
    const response = await patch(GENERAL, { topic: "x" }, meera);

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("channel_not_found");
  });

  it("AC-11 · a 251-character topic returns 400 validation_failed", async () => {
    const response = await patch(GENERAL, { topic: "t".repeat(251) }, priya);

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("validation_failed");
  });
});

describe("AC-08 · adding someone to a private channel", () => {
  it("AC-08 · Priya adds Vikram to #project-x → 201; again → 409 already_member", async () => {
    const first = await add(PROJECT_X, VIKRAM, priya);
    expect(first.status).toBe(201);

    const again = await add(PROJECT_X, VIKRAM, priya);
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe("already_member");
  });

  it("AC-08 · Vikram (not in #project-x) adding someone returns 403 not_a_member", async () => {
    const response = await add(PROJECT_X, PRIYA, vikram);

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("not_a_member");
  });
});

describe("AC-10 · leaving", () => {
  it("AC-10 · Priya leaves #general → 204; leaving again → 403 not_a_member", async () => {
    const first = await leave(GENERAL, priya);
    expect(first.status).toBe(204);

    const again = await leave(GENERAL, priya);
    expect(again.status).toBe(403);
    expect(await errorCode(again)).toBe("not_a_member");
  });
});

describe("AC-06 · joining a public channel", () => {
  it("AC-06 · Priya joins a public channel she isn't in → 200 ChannelView with membership member", async () => {
    const made = await create(vikram, { name: unique("ac06"), visibility: "public" });
    const { id } = await made.json();

    const preview = await (await get(id, priya)).json();
    expect(preview).toMatchObject({ membership: "none", canJoin: true, memberCount: 1 });

    const response = await join(id, priya);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, membership: "member", memberCount: 2 });
  });
});
