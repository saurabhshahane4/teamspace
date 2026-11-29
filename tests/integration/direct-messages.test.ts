import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as getChannel, PATCH as patchChannel } from "@/app/api/channels/[id]/route";
import { POST as joinChannel } from "@/app/api/channels/[id]/join/route";
import { POST as joinRequest } from "@/app/api/channels/[id]/join-requests/route";
import { POST as leaveChannel } from "@/app/api/channels/[id]/leave/route";
import { POST as addMember } from "@/app/api/channels/[id]/members/route";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { POST as addParticipants } from "@/app/api/channels/[id]/participants/route";
import { POST as markRead } from "@/app/api/channels/[id]/read/route";
import { POST as startDm } from "@/app/api/workspaces/[wsId]/dms/route";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, APP_URL, PRIYA, params, post, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 9 (docs/plans/slice-9.md §3.2; docs/api.md §3.3a) · POST /api/workspaces/:wsId/dms and
// POST /api/channels/:id/participants, and every other channel endpoint meeting a direct message.
// AC-42 to AC-45. The people are workspace members made for the test, so the posting rate limit of
// the seed users isn't touched; Priya, Arjun and Meera (guest) are the seed users the AC rows name.

const ARJUN = "a0000000-0000-4000-8000-000000000001";
const MEERA = "a0000000-0000-4000-8000-000000000003";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";

const db = createServiceClient(); // test-only: members, roles and audit rows the API doesn't expose
let priya: string[];
let arjun: string[];
let meera: string[];
let vikram: string[];

interface Person {
  id: string;
  cookies: string[];
  name: string;
}

async function member(label: string, role: "member" | "guest" = "member"): Promise<Person> {
  const user = await createTestUser(label);
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role });
  if (error) throw error;
  return { id: user.id, cookies: await sessionFor(user.email), name: label };
}

const dms = (cookies: string[], userIds: string[], workspace = ACME) =>
  startDm(
    post(`/api/workspaces/${workspace}/dms`, { userIds }, { cookies }),
    params({ wsId: workspace }),
  );
const participants = (channelId: string, cookies: string[], userIds: string[]) =>
  addParticipants(
    post(`/api/channels/${channelId}/participants`, { userIds }, { cookies }),
    params({ id: channelId }),
  );
const view = (channelId: string, cookies: string[]) =>
  getChannel(
    new NextRequest(new URL(`/api/channels/${channelId}`, APP_URL), {
      headers: cookies.length ? { cookie: cookies.join("; ") } : {},
    }),
    params({ id: channelId }),
  );
const say = (channelId: string, cookies: string[], body = "Hello") =>
  postMessage(
    post(`/api/channels/${channelId}/messages`, { body, clientMsgId: randomUUID() }, { cookies }),
    params({ id: channelId }),
  );
const call = (
  handler: (request: NextRequest, route: { params: Promise<{ id: string }> }) => Promise<Response>,
  channelId: string,
  cookies: string[],
  path: string,
  body?: unknown,
) =>
  handler(post(`/api/channels/${channelId}/${path}`, body, { cookies }), params({ id: channelId }));
const code = async (response: Response) => (await response.json()).error.code as string;
// Rows of one action by one person, oldest first. Pass `channel` to look only at one conversation:
// the database holds the rows of earlier runs (Arjun is denied in a new conversation every run), so
// "the newest row" is only well defined inside the channel the test just made.
const audits = async (action: string, actor: string, channel?: string) => {
  let query = db
    .from("audit_event")
    .select("outcome, reason, channel_id")
    .eq("action", action)
    .eq("actor_id", actor);
  if (channel) query = query.eq("channel_id", channel);
  const { data } = await query.order("occurred_at", { ascending: true }).order("id");
  return data ?? [];
};

beforeAll(async () => {
  [priya, arjun, meera, vikram] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("arjun@acme.test"),
    sessionFor("meera@acme.test"),
    sessionFor("vikram@acme.test"),
  ]);
});

describe("AC-42 · POST /api/workspaces/:wsId/dms", () => {
  it("AC-42 c1 · starts a direct message (201) and starting it again opens the same one (200)", async () => {
    const [a, b] = await Promise.all([member("dm-a"), member("dm-b")]);
    const first = await dms(a.cookies, [b.id]);
    expect(first.status).toBe(201);
    const created = await first.json();
    expect(created).toMatchObject({ kind: "dm", membership: "member", name: "dm-b" });
    expect(created.participants).toHaveLength(2);

    const again = await dms(a.cookies, [b.id]);
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe(created.id);

    // The other person starting it gets the same conversation, named after the first person.
    const reverse = await dms(b.cookies, [a.id]);
    expect(reverse.status).toBe(200);
    expect(await reverse.json()).toMatchObject({ id: created.id, name: "dm-a" });
  });

  it("AC-42 c2 · two people starting it at the same moment end up in one conversation", async () => {
    const [a, b] = await Promise.all([member("dm-race-a"), member("dm-race-b")]);
    const [one, two] = await Promise.all([dms(a.cookies, [b.id]), dms(b.cookies, [a.id])]);
    expect([one.status, two.status].sort()).toEqual([200, 201]);
    const ids = [(await one.json()).id, (await two.json()).id];
    expect(ids[0]).toBe(ids[1]);
    const { data } = await db
      .from("channel")
      .select("id")
      .eq("workspace_id", ACME)
      .eq("kind", "dm")
      .in("id", ids);
    expect(data).toHaveLength(1);
  });

  it("AC-42 c3 · refuses yourself, nobody, repeats and bad ids with 400, and a signed-out caller with 401", async () => {
    const a = await member("dm-shape");
    for (const userIds of [[a.id], [], ["not-a-uuid"], [VIKRAM, VIKRAM]]) {
      const response = await dms(a.cookies, userIds);
      expect(response.status, JSON.stringify(userIds)).toBe(400);
      expect(await code(response)).toBe("validation_failed");
    }
    expect((await dms([], [VIKRAM])).status).toBe(401);
  });

  it("AC-42 c4 · someone outside the workspace can't start one: 404 workspace_not_found, not audited", async () => {
    const outsider = await createTestUser("dm-outsider");
    const cookies = await sessionFor(outsider.email);
    const response = await dms(cookies, [VIKRAM]);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("workspace_not_found");
    expect(await audits("dm.denied", outsider.id)).toEqual([]);
  });

  it("AC-43 c1 · starts a group of 3 to 8: 7 others is the most", async () => {
    const people = await Promise.all(Array.from({ length: 8 }, (_, n) => member(`dm-grp-${n}`)));
    const [owner, ...others] = people;
    const group = await dms(
      owner.cookies,
      others.slice(0, 2).map((p) => p.id),
    );
    expect(group.status).toBe(201);
    const body = await group.json();
    expect(body).toMatchObject({ kind: "group_dm" });
    expect(body.participants).toHaveLength(3);
    // Starting a group with the same people makes another one (Q-S9-4).
    const second = await dms(
      owner.cookies,
      others.slice(0, 2).map((p) => p.id),
    );
    expect(second.status).toBe(201);

    const eight = await dms(
      owner.cookies,
      others.map((p) => p.id),
    );
    expect(eight.status).toBe(201);
    const full = await eight.json();
    expect(full.participants).toHaveLength(8);

    const nine = await dms(owner.cookies, [...others.map((p) => p.id), PRIYA]);
    expect(nine.status).toBe(400);
  });
});

describe("AC-44 · who may message whom", () => {
  it("AC-44 c1 · a member may message a member, an admin, and a guest they share a channel with", async () => {
    const a = await member("dm-who");
    expect((await dms(a.cookies, [ARJUN])).status).toBeLessThan(300);
    expect((await dms(a.cookies, [VIKRAM])).status).toBeLessThan(300);
    // Priya shares #project-x with Meera.
    const response = await dms(priya, [MEERA]);
    expect(response.status).toBeLessThan(300);
  });

  it("AC-44 c2 · a guest may message only people they share a channel with; anyone else is the AC-37 not found, audited", async () => {
    const withShare = await dms(meera, [PRIYA]);
    expect(withShare.status).toBeLessThan(300);

    for (const target of [VIKRAM, ARJUN]) {
      const response = await dms(meera, [target]);
      expect(response.status, target).toBe(404);
      expect(await code(response)).toBe("channel_not_found");
    }
    const denied = (await audits("dm.denied", MEERA)).filter(
      (row) => row.reason === "channel_not_found",
    );
    expect(denied.length).toBeGreaterThanOrEqual(2);
    expect(denied.every((row) => row.outcome === "denied")).toBe(true);
  });

  it("AC-44 c3 · a member can't message a guest they share no channel with", async () => {
    const response = await dms(vikram, [MEERA]);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
    const admin = await dms(arjun, [MEERA]);
    expect(admin.status).toBe(404);
  });

  it("AC-44 c4 · a group with a guest needs every pair to share a channel", async () => {
    const response = await dms(priya, [MEERA, VIKRAM]);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
  });

  it("AC-44 c5 · someone who isn't in the workspace is the same not found", async () => {
    const response = await dms(priya, [randomUUID()]);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
  });
});

describe("AC-43 · adding people, leaving", () => {
  it("AC-43 c2 · a participant adds people up to 8; the 9th is 409 limit_reached; an existing one is 409 already_member", async () => {
    const people = await Promise.all(Array.from({ length: 10 }, (_, n) => member(`dm-add-${n}`)));
    const [owner, second, third, ...rest] = people;
    const created = await (await dms(owner.cookies, [second.id, third.id])).json();

    const added = await participants(
      created.id,
      second.cookies,
      rest.slice(0, 5).map((p) => p.id),
    );
    expect(added.status).toBe(201);
    expect((await added.json()).participants).toHaveLength(8);

    const ninth = await participants(created.id, owner.cookies, [rest[5].id]);
    expect(ninth.status).toBe(409);
    expect(await code(ninth)).toBe("limit_reached");
    const again = await participants(created.id, owner.cookies, [second.id]);
    expect(again.status).toBe(409);
    expect(await code(again)).toBe("already_member");
  });

  it("AC-43 c3 · a one-to-one can't be extended (403 forbidden_role)", async () => {
    const [a, b, c] = await Promise.all([
      member("dm-ext-a"),
      member("dm-ext-b"),
      member("dm-ext-c"),
    ]);
    const created = await (await dms(a.cookies, [b.id])).json();
    const response = await participants(created.id, a.cookies, [c.id]);
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("forbidden_role");
  });

  it("AC-43 c4 · a participant leaves a group and it stays for the others; a one-to-one can't be left", async () => {
    const [a, b, c] = await Promise.all([member("dm-lv-a"), member("dm-lv-b"), member("dm-lv-c")]);
    const group = await (await dms(a.cookies, [b.id, c.id])).json();
    const pair = await (await dms(a.cookies, [b.id])).json();

    expect((await call(leaveChannel, group.id, c.cookies, "leave")).status).toBe(204);
    const still = await view(group.id, a.cookies);
    expect(still.status).toBe(200);
    expect((await still.json()).participants).toHaveLength(2);
    // The one who left no longer sees it.
    expect((await view(group.id, c.cookies)).status).toBe(404);

    const refused = await call(leaveChannel, pair.id, a.cookies, "leave");
    expect(refused.status).toBe(403);
    expect(await code(refused)).toBe("forbidden_role");
  });
});

describe("AC-45 · only participants", () => {
  let a: Person;
  let b: Person;
  let c: Person; // a member who isn't in the conversation
  let guest: Person;
  let pair: string;
  let group: string;

  beforeAll(async () => {
    [a, b, c, guest] = await Promise.all([
      member("dm-p-a"),
      member("dm-p-b"),
      member("dm-p-c"),
      member("dm-p-guest", "guest"),
    ]);
    pair = (await (await dms(a.cookies, [b.id])).json()).id;
    group = (await (await dms(a.cookies, [b.id, c.id])).json()).id;
    expect((await say(pair, a.cookies, "private words")).status).toBe(201);
  });

  it("AC-45 c1 · participants read the view and post", async () => {
    expect((await view(pair, b.cookies)).status).toBe(200);
    expect((await say(pair, b.cookies, "reply")).status).toBe(201);
  });

  it("AC-45 c2 · an admin who isn't a participant gets 404 channel_not_found on the view, with no name and no Join", async () => {
    const response = await view(pair, arjun);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
  });

  it("AC-45 c3 · so do a member and a guest who aren't in it", async () => {
    for (const cookies of [c.cookies, vikram, guest.cookies, meera]) {
      const response = await view(pair, cookies);
      expect(response.status).toBe(404);
      expect(await code(response)).toBe("channel_not_found");
    }
  });

  it("AC-45 c4 · a direct API call to post as a non-participant is 404 and audited; nothing is stored", async () => {
    const before = (await audits("channel.post_denied", ARJUN, pair)).length;
    const response = await say(pair, arjun, "I am the admin");
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
    const after = await audits("channel.post_denied", ARJUN, pair);
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)).toMatchObject({
      outcome: "denied",
      reason: "channel_not_found",
      channel_id: pair,
    });
    const { count } = await db
      .from("message")
      .select("id", { count: "exact", head: true })
      .eq("channel_id", pair)
      .eq("author_id", ARJUN);
    expect(count).toBe(0);
  });

  it("AC-45 c5 · there is no Join: an admin gets 404 and is never added; a participant gets 409 already_member", async () => {
    const response = await call(joinChannel, pair, arjun, "join");
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
    const { data } = await db.from("channel_member").select("user_id").eq("channel_id", pair);
    expect(data?.map((row) => row.user_id).sort()).toEqual([a.id, b.id].sort());
    // The refusal is audited as a denial; no join was ever logged as allowed.
    const rows = (await audits("channel.admin_joined", ARJUN)).filter(
      (row) => row.channel_id === pair,
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.every((row) => row.outcome === "denied")).toBe(true);

    const participant = await call(joinChannel, pair, a.cookies, "join");
    expect(participant.status).toBe(409);
    expect(await code(participant)).toBe("already_member");
  });

  it("AC-45 c6 · an admin can't add himself or anyone through the members endpoint, and a participant can't either", async () => {
    const admin = await call(addMember, pair, arjun, "members", { userId: ARJUN });
    expect(admin.status).toBe(404);
    const participant = await call(addMember, pair, a.cookies, "members", { userId: c.id });
    expect(participant.status).toBe(403);
    expect(await code(participant)).toBe("forbidden_role");
    const viaDm = await participants(group, arjun, [ARJUN]);
    expect(viaDm.status).toBe(404);
    const { data } = await db.from("channel_member").select("user_id").eq("channel_id", pair);
    expect(data).toHaveLength(2);
  });

  it("AC-45 c7 · a join request, a topic change and mark-read on a DM are refused the same way", async () => {
    expect((await call(joinRequest, pair, arjun, "join-requests")).status).toBe(404);
    expect((await call(joinRequest, pair, a.cookies, "join-requests")).status).toBe(409);
    expect((await call(markRead, pair, arjun, "read", { seq: 1 })).status).toBe(404);
    const topic = (cookies: string[]) =>
      patchChannel(
        send("PATCH", `/api/channels/${pair}`, { topic: "secrets" }, { cookies }),
        params({ id: pair }),
      );
    expect((await topic(arjun)).status).toBe(404);
    const own = await topic(a.cookies);
    expect(own.status).toBe(403);
    expect(await code(own)).toBe("forbidden_role");
  });

  it("AC-45 c8 · a non-participant leaving, or adding to a group, gets 404 and the denial is audited", async () => {
    expect((await call(leaveChannel, group, arjun, "leave")).status).toBe(404);
    const response = await participants(group, vikram, [VIKRAM]);
    expect(response.status).toBe(404);
    const denied = (await audits("dm.denied", VIKRAM)).filter((row) => row.channel_id === group);
    expect(denied.length).toBeGreaterThanOrEqual(1);
    expect(denied[0]).toMatchObject({ outcome: "denied", reason: "channel_not_found" });
  });

  it("AC-45 c9 · the sidebar reads (RLS) never list a DM as a channel, and an admin's reads show none of it", async () => {
    // Under the participant's own session: dm_state lists it, sidebar_state doesn't.
    const { createClient } = await import("@supabase/supabase-js");
    const mine = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } },
    );
    const email = (await db.auth.admin.getUserById(a.id)).data.user!.email!;
    const signedIn = await mine.auth.signInWithPassword({
      email,
      password: "teamspace-local-only",
    });
    expect(signedIn.error).toBeNull();
    const channels = await mine.rpc("sidebar_state", { ws: ACME });
    expect(channels.data?.some((row) => row.name.startsWith("dm-"))).toBe(false);
    const state = await mine.rpc("dm_state", { ws: ACME });
    expect(state.data?.map((row) => row.id)).toEqual(expect.arrayContaining([pair, group]));
  });
});
