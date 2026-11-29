import { beforeAll, describe, expect, it } from "vitest";
import { POST as heartbeat } from "@/app/api/workspaces/[wsId]/heartbeat/route";
import { GET as listMembers } from "@/app/api/workspaces/[wsId]/members/route";
import { PATCH as patchMember } from "@/app/api/workspaces/[wsId]/members/[userId]/route";
import { PATCH as renameWorkspace } from "@/app/api/workspaces/[wsId]/route";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { createServiceClient } from "@/lib/supabase/service";
import { params, send } from "./support/http";
import { addChannel, addPerson, makeWorkspace, type Person } from "./support/workspace";

// Slice 14 (docs/plans/slice-14.md §3.4) · docs/api.md §3.2 · AC-70, AC-71. A workspace of its own:
// an admin, a second admin, two members and a guest. Test-only service client reads stored rows.
const db = createServiceClient();

let ws: string;
let admin: Person;
let admin2: Person;
let member: Person;
let victim: Person;
let guest: Person;
let channel: string;

beforeAll(async () => {
  const made = await makeWorkspace("members");
  ws = made.ws;
  admin = made.admin;
  admin2 = await addPerson(ws, "admin-two", "admin");
  member = await addPerson(ws, "member-one", "member");
  victim = await addPerson(ws, "member-two", "member");
  guest = await addPerson(ws, "guest-one", "guest", false);
  channel = await addChannel(ws, admin.id, "general", [admin2.id, member.id, victim.id]);
});

const change = (who: Person, target: string, body: unknown, workspace = ws) =>
  patchMember(
    send("PATCH", `/api/workspaces/${workspace}/members/${target}`, body, { cookies: who.cookies }),
    params({ wsId: workspace, userId: target }),
  );
const list = (who: Person, query = "") =>
  listMembers(
    send("GET", `/api/workspaces/${ws}/members${query}`, undefined, { cookies: who.cookies }),
    params({ wsId: ws }),
  );
const rename = (who: Person, body: unknown) =>
  renameWorkspace(
    send("PATCH", `/api/workspaces/${ws}`, body, { cookies: who.cookies }),
    params({ wsId: ws }),
  );
const beat = (who: Person) =>
  heartbeat(
    send("POST", `/api/workspaces/${ws}/heartbeat`, undefined, { cookies: who.cookies }),
    params({ wsId: ws }),
  );
const post = (who: Person, body: string) =>
  postMessage(
    send(
      "POST",
      `/api/channels/${channel}/messages`,
      { body, clientMsgId: crypto.randomUUID() },
      { cookies: who.cookies },
    ),
    params({ id: channel }),
  );
const roleOf = async (id: string) =>
  (
    await db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", ws)
      .eq("user_id", id)
      .maybeSingle()
  ).data?.role ?? null;
const audits = async (action: string, target?: string) => {
  let query = db
    .from("audit_event")
    .select("action, outcome, reason, actor_id, target_id, metadata")
    .eq("workspace_id", ws)
    .eq("action", action);
  if (target) query = query.eq("target_id", target);
  return (await query).data ?? [];
};

describe("PATCH /api/workspaces/:wsId (rename)", () => {
  it("AC-70 c1 · an admin renames the workspace and gets the new name", async () => {
    const response = await rename(admin, { name: "  Northwind Traders " });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "Northwind Traders" });
    expect((await db.from("workspace").select("name").eq("id", ws).single()).data?.name).toBe(
      "Northwind Traders",
    );
    expect(await audits("workspace.renamed")).toHaveLength(1);
  });

  it("AC-70 c2 · a blank name, 81 characters and unknown keys are 400", async () => {
    for (const body of [
      { name: "   " },
      { name: "x".repeat(81) },
      {},
      { name: "ok", extra: 1 },
      { name: 5 },
    ]) {
      const response = await rename(admin, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    expect((await rename(admin, { name: "x".repeat(80) })).status).toBe(200);
    await rename(admin, { name: "Northwind Traders" });
  });

  it("AC-70 c4 · a member gets 403 forbidden_role and the denial is audited", async () => {
    const response = await rename(member, { name: "Hijacked" });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect((await db.from("workspace").select("name").eq("id", ws).single()).data?.name).toBe(
      "Northwind Traders",
    );
    const denied = await audits("workspace.denied");
    expect(denied.length).toBeGreaterThan(0);
    expect(denied[0]).toMatchObject({
      outcome: "denied",
      reason: "forbidden_role",
      actor_id: member.id,
    });
  });

  it("AC-70 c4 · an outsider gets 404 workspace_not_found and nothing is audited against the workspace", async () => {
    const outsider = await makeWorkspace("outsider");
    const before = (await audits("workspace.denied")).length;
    const response = await rename(outsider.admin, { name: "Hijacked" });
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("workspace_not_found");
    expect(await audits("workspace.denied")).toHaveLength(before);
  });

  it("AC-70 c4 · needs a signed-in person", async () => {
    const response = await rename({ id: "", email: "", cookies: [] }, { name: "x" });
    expect(response.status).toBe(401);
  });
});

describe("GET /api/workspaces/:wsId/members", () => {
  it("AC-71 c1 · an admin lists everyone with email, role, status and last active", async () => {
    const response = await list(admin);
    expect(response.status).toBe(200);
    const { members } = await response.json();
    expect(members).toHaveLength(5);
    expect(members.find((m: { userId: string }) => m.userId === member.id)).toMatchObject({
      email: member.email,
      role: "member",
      status: "active",
    });
    expect(members.find((m: { userId: string }) => m.userId === guest.id).role).toBe("guest");
    expect(members[0]).toHaveProperty("lastActiveAt");
  });

  it("AC-71 c2 · q matches a name or an email, ignoring case", async () => {
    const byName = await (await list(admin, "?q=MEMBER-TWO")).json();
    expect(byName.members.map((m: { userId: string }) => m.userId)).toEqual([victim.id]);
    const byEmail = await (
      await list(admin, `?q=${encodeURIComponent(guest.email.toUpperCase())}`)
    ).json();
    expect(byEmail.members.map((m: { userId: string }) => m.userId)).toEqual([guest.id]);
    expect((await list(admin, "?q=" + "x".repeat(81))).status).toBe(400);
  });

  it("AC-71 c3 · a member gets 403 forbidden_role, audited as member.denied", async () => {
    const response = await list(member);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect(
      (await audits("member.denied")).some(
        (row) => row.actor_id === member.id && row.reason === "forbidden_role",
      ),
    ).toBe(true);
  });
});

describe("PATCH /api/workspaces/:wsId/members/:userId", () => {
  it("AC-71 c4 · an admin changes a member to admin and back, each audited with the old and new role", async () => {
    const up = await change(admin, member.id, { role: "admin" });
    expect(up.status).toBe(200);
    expect(await up.json()).toEqual({ role: "admin", status: "active" });
    expect(await roleOf(member.id)).toBe("admin");
    const down = await change(admin, member.id, { role: "member" });
    expect(down.status).toBe(200);
    expect(await roleOf(member.id)).toBe("member");
    const rows = await audits("member.role_changed", member.id);
    expect(rows.map((r) => r.metadata)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: "member", to: "admin" }),
        expect.objectContaining({ from: "admin", to: "member" }),
      ]),
    );
  });

  it("AC-71 c5 · a member gets 403 forbidden_role and nothing changes", async () => {
    const response = await change(member, victim.id, { role: "admin" });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_role");
    expect(await roleOf(victim.id)).toBe("member");
    const denied = await change(member, victim.id, { status: "deactivated" });
    expect(denied.status).toBe(403);
    expect((await audits("member.denied")).some((row) => row.actor_id === member.id)).toBe(true);
  });

  it("AC-71 c6 · a guest's role can't be changed here, and nobody can deactivate themselves (Q-S14-8, Q-S14-9)", async () => {
    const guestRole = await change(admin, guest.id, { role: "member" });
    expect(guestRole.status).toBe(400);
    expect((await guestRole.json()).error.fields).toHaveProperty("role");
    const self = await change(admin2, admin2.id, { status: "deactivated" });
    expect(self.status).toBe(400);
    expect((await self.json()).error.fields).toHaveProperty("userId");
    expect(await roleOf(admin2.id)).toBe("admin");
  });

  it("AC-71 c6 · a body with both keys, none, or unknown values is 400; an unknown person is 404", async () => {
    for (const body of [
      { role: "admin", status: "active" },
      {},
      { role: "owner" },
      { status: "gone" },
      { role: "admin", x: 1 },
    ]) {
      expect((await change(admin, victim.id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await change(admin, crypto.randomUUID(), { role: "admin" })).status).toBe(404);
  });

  it("AC-71 c7 · the last admin can't be demoted or deactivated: 409 last_admin, audited", async () => {
    const solo = await makeWorkspace("solo");
    const demote = await change(solo.admin, solo.admin.id, { role: "member" }, solo.ws);
    expect(demote.status).toBe(409);
    expect((await demote.json()).error.code).toBe("last_admin");
    const deactivate = await change(solo.admin, solo.admin.id, { status: "deactivated" }, solo.ws);
    expect(deactivate.status).toBe(400); // oneself, Q-S14-9
    expect(
      (await db.from("workspace_member").select("role").eq("user_id", solo.admin.id).single()).data
        ?.role,
    ).toBe("admin");
    const rows = await db
      .from("audit_event")
      .select("reason")
      .eq("workspace_id", solo.ws)
      .eq("action", "member.denied");
    expect(rows.data?.some((r) => r.reason === "last_admin")).toBe(true);
  });

  it("AC-71 c7 · two admins demoting each other at the same moment leave exactly one admin", async () => {
    const pair = await makeWorkspace("pair");
    const second = await addPerson(pair.ws, "pair-two", "admin");
    const results = await Promise.all([
      change(pair.admin, second.id, { role: "member" }, pair.ws),
      change(second, pair.admin.id, { role: "member" }, pair.ws),
    ]);
    // One change wins; the other finds either that its actor is no longer an admin (403) or that
    // it would leave none (409). Without the lock both would succeed.
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const { data } = await db.from("workspace_member").select("role").eq("workspace_id", pair.ws);
    expect(data?.filter((row) => row.role === "admin")).toHaveLength(1);
  });

  it("AC-71 c7 · two admins deactivating each other at the same moment leave exactly one admin", async () => {
    const pair = await makeWorkspace("pair2");
    const second = await addPerson(pair.ws, "pair2-two", "admin");
    const results = await Promise.all([
      change(pair.admin, second.id, { status: "deactivated" }, pair.ws),
      change(second, pair.admin.id, { status: "deactivated" }, pair.ws),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const { data } = await db.from("workspace_member").select("role").eq("workspace_id", pair.ws);
    expect(data?.filter((row) => row.role === "admin")).toHaveLength(1);
  });
});

describe("a deactivated person (AC-71, Q-S14-6, Q-S14-7)", () => {
  it("AC-71 c8 · their still-valid session is refused by /api, the heartbeat says why, and reactivation restores access", async () => {
    expect((await beat(victim)).status).toBe(200);
    expect((await post(victim, "before")).status).toBe(201);

    const off = await change(admin, victim.id, { status: "deactivated" });
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ role: "member", status: "deactivated" });
    expect(await roleOf(victim.id)).toBeNull();

    const heartbeatResponse = await beat(victim);
    expect(heartbeatResponse.status).toBe(403);
    expect((await heartbeatResponse.json()).error.code).toBe("member_deactivated");
    const posted = await post(victim, "after");
    expect([403, 404]).toContain(posted.status);
    expect((await change(victim, victim.id, { role: "admin" })).status).toBe(403);
    expect((await rename(victim, { name: "x" })).status).toBe(403);
    expect((await audits("member.deactivated", victim.id)).length).toBe(1);

    const listed = await (await list(admin, `?q=${encodeURIComponent(victim.email)}`)).json();
    expect(listed.members[0]).toMatchObject({
      userId: victim.id,
      status: "deactivated",
      role: "member",
    });
    expect(
      (await db.from("message").select("id").eq("channel_id", channel)).data?.length,
    ).toBeGreaterThan(0);

    const on = await change(admin, victim.id, { status: "active" });
    expect(on.status).toBe(200);
    expect(await roleOf(victim.id)).toBe("member");
    expect((await beat(victim)).status).toBe(200);
    expect((await post(victim, "back")).status).toBe(201);
    expect((await audits("member.reactivated", victim.id)).length).toBe(1);
  });

  it("AC-71 c9 · a heartbeat from an outsider is 404 workspace_not_found; from nobody, 401", async () => {
    const outsider = await makeWorkspace("beat-outsider");
    expect((await beat(outsider.admin)).status).toBe(404);
    expect((await beat({ id: "", email: "", cookies: [] })).status).toBe(401);
  });

  it("AC-71 c9 · the heartbeat records last_active_at", async () => {
    await beat(admin2);
    const row = (
      await db.from("workspace_member").select("last_active_at").eq("user_id", admin2.id).single()
    ).data;
    expect(row?.last_active_at).not.toBeNull();
  });
});
