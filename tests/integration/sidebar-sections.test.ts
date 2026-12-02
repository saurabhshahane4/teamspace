import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { DELETE as unstar, PUT as star } from "@/app/api/channels/[id]/star/route";
import { PUT as move } from "@/app/api/channels/[id]/section/route";
import {
  DELETE as deleteSection,
  PATCH as renameSection,
} from "@/app/api/sidebar-sections/[id]/route";
import { PUT as collapse } from "@/app/api/workspaces/[wsId]/sidebar-collapsed/route";
import { POST as createSection } from "@/app/api/workspaces/[wsId]/sidebar-sections/route";
import { createServiceClient } from "@/lib/supabase/service";
import { params, send } from "./support/http";
import { addChannel, addPerson, makeWorkspace, type Person } from "./support/workspace";

// Slice 17 (docs/plans/slice-17.md §3.4) · the sidebar routes (docs/api.md §3.5c): star, sections,
// Move to… and collapse. AC-83 to AC-85. A workspace made for this file, so the seed users'
// sidebars are never touched.

const db = createServiceClient(); // test-only: rows and audit the API doesn't expose
let ws: string;
let admin: Person;
let owner: Person;
let other: Person;
let guest: Person;
let open: string; // public, owner and other in it
let notJoined: string; // public, owner not in it
let secret: string; // private, owner not in it
let otherWs: string;

const code = async (response: Response) => (await response.json()).error.code as string;
const denials = async (actor: string) =>
  (
    await db
      .from("audit_event")
      .select("outcome, reason, target_type, target_id, metadata")
      .eq("action", "sidebar.denied")
      .eq("actor_id", actor)
      .order("occurred_at")
      .order("id")
  ).data ?? [];

const starCall = (handler: typeof star, who: Person | null, id: string) =>
  handler(
    send(handler === star ? "PUT" : "DELETE", `/api/channels/${id}/star`, undefined, {
      cookies: who?.cookies ?? [],
    }),
    params({ id }),
  );
const create = (who: Person | null, name: unknown, wsId = ws) =>
  createSection(
    send(
      "POST",
      `/api/workspaces/${wsId}/sidebar-sections`,
      { name },
      { cookies: who?.cookies ?? [] },
    ),
    params({ wsId }),
  );
const rename = (who: Person | null, id: string, name: unknown) =>
  renameSection(
    send("PATCH", `/api/sidebar-sections/${id}`, { name }, { cookies: who?.cookies ?? [] }),
    params({ id }),
  );
const remove = (who: Person | null, id: string) =>
  deleteSection(
    send("DELETE", `/api/sidebar-sections/${id}`, undefined, { cookies: who?.cookies ?? [] }),
    params({ id }),
  );
const moveTo = (who: Person | null, id: string, body: unknown) =>
  move(
    send("PUT", `/api/channels/${id}/section`, body, { cookies: who?.cookies ?? [] }),
    params({ id }),
  );
const collapseCall = (who: Person | null, body: unknown, wsId = ws) =>
  collapse(
    send("PUT", `/api/workspaces/${wsId}/sidebar-collapsed`, body, { cookies: who?.cookies ?? [] }),
    params({ wsId }),
  );

beforeAll(async () => {
  ({ ws, admin } = await makeWorkspace("sidebar"));
  [owner, other, guest] = await Promise.all([
    addPerson(ws, "sidebar-owner", "member"),
    addPerson(ws, "sidebar-other", "member"),
    addPerson(ws, "sidebar-guest", "guest"),
  ]);
  open = await addChannel(ws, admin.id, `sb-open-${randomUUID().slice(0, 6)}`, [
    owner.id,
    other.id,
  ]);
  notJoined = await addChannel(ws, admin.id, `sb-pub-${randomUUID().slice(0, 6)}`, []);
  const made = await db.rpc("create_channel", {
    p_actor: admin.id,
    p_workspace: ws,
    p_name: `sb-secret-${randomUUID().slice(0, 6)}`,
    p_visibility: "private",
    p_topic: null as unknown as string,
    p_request_id: "test",
  });
  if (made.error) throw made.error;
  secret = (made.data as { channel: { id: string } }).channel.id;
  otherWs = (await makeWorkspace("sidebar-elsewhere")).ws;
});

describe("401 and 400 on every sidebar route", () => {
  it("AC-83 c6 · signed out: 401 unauthenticated", async () => {
    const id = randomUUID();
    for (const response of [
      await starCall(star, null, open),
      await starCall(unstar, null, open),
      await create(null, "X"),
      await rename(null, id, "X"),
      await remove(null, id),
      await moveTo(null, open, { sectionId: null }),
      await collapseCall(null, { section: "channels", collapsed: true }),
    ]) {
      expect(response.status).toBe(401);
      expect(await code(response)).toBe("unauthenticated");
    }
  });

  it("AC-85 c10 · bad bodies: 400 validation_failed", async () => {
    for (const response of [
      await create(owner, ""),
      await create(owner, "a".repeat(41)),
      await create(owner, 42),
      await moveTo(owner, open, { sectionId: "projects" }),
      await collapseCall(owner, { section: "threads", collapsed: true }),
      await collapseCall(owner, { section: "channels" }),
    ]) {
      expect(response.status).toBe(400);
      expect(await code(response)).toBe("validation_failed");
    }
  });
});

describe("PUT and DELETE /api/channels/:id/star (AC-84)", () => {
  it("AC-84 c7 · a member stars and unstars; repeats are idempotent; the row is theirs alone", async () => {
    expect((await starCall(star, owner, open)).status).toBe(204);
    expect((await starCall(star, owner, open)).status).toBe(204);
    const rows = await db.from("sidebar_star").select("user_id").eq("channel_id", open);
    expect(rows.data).toEqual([{ user_id: owner.id }]);
    expect((await starCall(unstar, owner, open)).status).toBe(204);
    expect((await starCall(unstar, owner, open)).status).toBe(204);
    expect((await db.from("sidebar_star").select("user_id").eq("channel_id", open)).data).toEqual(
      [],
    );
  });

  it("AC-84 c8 · a public channel they aren't in: 403 not_a_member, audited", async () => {
    const response = await starCall(star, owner, notJoined);
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("not_a_member");
    expect(await denials(owner.id)).toContainEqual({
      outcome: "denied",
      reason: "not_a_member",
      target_type: "channel",
      target_id: notJoined,
      metadata: { operation: "star" },
    });
  });

  it("AC-37 c3 · a private channel they aren't in, or a guest outside a channel: 404 channel_not_found, audited", async () => {
    const response = await starCall(star, owner, secret);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("channel_not_found");
    const forGuest = await starCall(star, guest, open);
    expect(forGuest.status).toBe(404);
    expect(await code(forGuest)).toBe("channel_not_found");
    expect((await denials(guest.id)).map((row) => row.reason)).toContain("channel_not_found");
  });

  it("AC-84 c8 · an unknown or malformed id: 404, nothing to audit", async () => {
    const before = (await denials(other.id)).length;
    const unknown = randomUUID();
    expect((await starCall(star, other, unknown)).status).toBe(404);
    const malformed = await star(
      send("PUT", "/api/channels/nope/star", undefined, { cookies: other.cookies }),
      params({ id: "nope" }),
    );
    expect(malformed.status).toBe(404);
    expect((await denials(other.id)).length).toBe(before);
  });
});

describe("sections (AC-85)", () => {
  let projects: string;

  it("AC-85 c11 · POST creates a section: 201 with the trimmed name", async () => {
    const response = await create(owner, "  Projects ");
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ name: "Projects", collapsed: false });
    projects = body.id;
  });

  it("AC-85 c11 · the same name in any case: 409 section_name_taken; someone else may use it", async () => {
    const response = await create(owner, "PROJECTS");
    expect(response.status).toBe(409);
    expect(await code(response)).toBe("section_name_taken");
    expect((await create(other, "Projects")).status).toBe(201);
  });

  it("AC-85 c11 · a guest has sections too; a workspace they aren't in: 404 workspace_not_found", async () => {
    expect((await create(guest, "Client")).status).toBe(201);
    const response = await create(owner, "Elsewhere", otherWs);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("workspace_not_found");
  });

  it("AC-85 c12 · the 21st section: 409 limit_reached", async () => {
    for (let n = 2; n <= 20; n += 1) expect((await create(owner, `Extra ${n}`)).status).toBe(201);
    const response = await create(owner, "One too many");
    expect(response.status).toBe(409);
    expect(await code(response)).toBe("limit_reached");
  });

  it("AC-85 c13 · PATCH renames the owner's own; anyone else's is 404 section_not_found, audited", async () => {
    const response = await rename(owner, projects, "Launch");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: projects, name: "Launch" });
    const taken = await rename(owner, projects, "extra 2");
    expect(taken.status).toBe(409);
    const foreign = await rename(other, projects, "Mine");
    expect(foreign.status).toBe(404);
    expect(await code(foreign)).toBe("section_not_found");
    expect(await denials(other.id)).toContainEqual({
      outcome: "denied",
      reason: "section_not_found",
      target_type: "sidebar_section",
      target_id: projects,
      metadata: { operation: "rename_section" },
    });
  });

  it("AC-85 c14 · Move to… puts a conversation in a section and back; not into someone else's", async () => {
    expect((await moveTo(owner, open, { sectionId: projects })).status).toBe(204);
    expect((await moveTo(owner, open, { sectionId: projects })).status).toBe(204);
    const placed = await db.from("sidebar_placement").select("section_id").eq("user_id", owner.id);
    expect(placed.data).toEqual([{ section_id: projects }]);

    const othersSection = (
      await db.from("sidebar_section").select("id").eq("user_id", other.id).single()
    ).data!.id;
    const foreign = await moveTo(owner, open, { sectionId: othersSection });
    expect(foreign.status).toBe(404);
    expect(await code(foreign)).toBe("section_not_found");

    const notIn = await moveTo(owner, secret, { sectionId: projects });
    expect(notIn.status).toBe(404);
    expect(await code(notIn)).toBe("channel_not_found");

    expect((await moveTo(owner, open, { sectionId: null })).status).toBe(204);
    expect(
      (await db.from("sidebar_placement").select("section_id").eq("user_id", owner.id)).data,
    ).toEqual([]);
  });

  it("AC-85 c15 · DELETE removes the section and its placements; a second DELETE is 404", async () => {
    expect((await moveTo(owner, open, { sectionId: projects })).status).toBe(204);
    const foreign = await remove(other, projects);
    expect(foreign.status).toBe(404);
    expect((await remove(owner, projects)).status).toBe(204);
    expect(
      (await db.from("sidebar_placement").select("section_id").eq("user_id", owner.id)).data,
    ).toEqual([]);
    const again = await remove(owner, projects);
    expect(again.status).toBe(404);
    expect(await code(again)).toBe("section_not_found");
  });
});

describe("PUT /api/workspaces/:wsId/sidebar-collapsed (AC-83)", () => {
  it("AC-83 c6 · collapses and expands a built-in section; idempotent", async () => {
    expect((await collapseCall(owner, { section: "channels", collapsed: true })).status).toBe(204);
    expect((await collapseCall(owner, { section: "channels", collapsed: true })).status).toBe(204);
    const rows = await db
      .from("sidebar_collapsed")
      .select("section")
      .eq("user_id", owner.id)
      .eq("workspace_id", ws);
    expect(rows.data).toEqual([{ section: "channels" }]);
    expect((await collapseCall(owner, { section: "channels", collapsed: false })).status).toBe(204);
  });

  it("AC-83 c6 · a personal section collapses; someone else's is 404 section_not_found, audited", async () => {
    const mine = (await (await create(owner, "Collapsible")).json()).id as string;
    expect((await collapseCall(owner, { section: mine, collapsed: true })).status).toBe(204);
    expect(
      (await db.from("sidebar_section").select("collapsed").eq("id", mine).single()).data,
    ).toEqual({ collapsed: true });
    const foreign = await collapseCall(other, { section: mine, collapsed: true });
    expect(foreign.status).toBe(404);
    expect(await code(foreign)).toBe("section_not_found");
    expect((await denials(other.id)).map((row) => row.metadata)).toContainEqual({
      operation: "collapse",
    });
  });

  it("AC-83 c6 · a workspace they aren't in: 404 workspace_not_found, nothing audited there", async () => {
    const response = await collapseCall(owner, { section: "dms", collapsed: true }, otherWs);
    expect(response.status).toBe(404);
    expect(await code(response)).toBe("workspace_not_found");
    const audited = await db
      .from("audit_event")
      .select("id")
      .eq("action", "sidebar.denied")
      .eq("workspace_id", otherWs);
    expect(audited.data).toEqual([]);
  });
});
