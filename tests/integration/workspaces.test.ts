import { describe, expect, it } from "vitest";
import { POST as signIn } from "@/app/api/auth/sign-in/route";
import { POST as openWorkspace } from "@/app/api/workspaces/[wsId]/open/route";
import { POST as createWorkspace } from "@/app/api/workspaces/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, post, sessionCookies, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// docs/api.md §3.1, §3.2 · AC-03, AC-04, AC-39. Each test signs in a fresh user with a random
// email, so the seed users and their landing pages never change.
const db = createServiceClient(); // test-only: checking rows

async function signInAs(email: string, password: string) {
  return signIn(post("/api/auth/sign-in", { email, password }));
}

async function freshSession(label: string) {
  const user = await createTestUser(label);
  const response = await signInAs(user.email, user.password);
  expect(response.status).toBe(200);
  return {
    ...user,
    cookies: sessionCookies(response),
    redirectTo: (await response.json()).redirectTo,
  };
}

async function create(cookies: string[], name: string) {
  return createWorkspace(post("/api/workspaces", { name }, { cookies }));
}

async function open(cookies: string[], wsId: string) {
  return openWorkspace(
    post(`/api/workspaces/${wsId}/open`, undefined, { cookies }),
    params({ wsId }),
  );
}

describe("POST /api/workspaces", () => {
  it("AC-39 · POST /api/workspaces returns 201 and the caller is its admin", async () => {
    const { id, cookies } = await freshSession("creator");

    const response = await create(cookies, "  Northwind  ");

    expect(response.status).toBe(201);
    const workspace = await response.json();
    expect(workspace).toEqual({ id: expect.any(String), name: "Northwind", role: "admin" });
    const { data: members } = await db
      .from("workspace_member")
      .select("user_id, role")
      .eq("workspace_id", workspace.id);
    expect(members).toEqual([{ user_id: id, role: "admin" }]);
    const { data: row } = await db
      .from("workspace")
      .select("created_by")
      .eq("id", workspace.id)
      .single();
    expect(row?.created_by).toBe(id);
  });

  it("AC-04 · an empty or 81-character name returns 400 validation_failed with fields.name", async () => {
    const { cookies } = await freshSession("noname");

    for (const name of ["   ", "n".repeat(81)]) {
      const response = await create(cookies, name);
      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("validation_failed");
      expect(Object.keys(error.fields)).toContain("name");
    }
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await create([], "Nobody's");
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthenticated");
  });
});

describe("POST /api/auth/sign-in landing", () => {
  it("AC-04 · sign-in for a user with no workspace returns redirectTo /workspaces/new", async () => {
    const { redirectTo } = await freshSession("lonely");
    expect(redirectTo).toBe("/workspaces/new");
  });

  it("AC-03 · after opening a second workspace, sign-in returns redirectTo for that workspace", async () => {
    const user = await freshSession("traveller");
    const first = await (await create(user.cookies, "First")).json();
    const second = await (await create(user.cookies, "Second")).json();

    // Creating the second made it the last one used; opening the first moves it back.
    expect((await signInAs(user.email, user.password).then((r) => r.json())).redirectTo).toBe(
      `/w/${second.id}`,
    );
    const opened = await open(user.cookies, first.id);
    expect(opened.status).toBe(204);

    const again = await signInAs(user.email, user.password);
    expect((await again.json()).redirectTo).toBe(`/w/${first.id}`);
    const { data: profile } = await db
      .from("profile")
      .select("last_workspace_id")
      .eq("id", user.id)
      .single();
    expect(profile?.last_workspace_id).toBe(first.id);
  });
});

describe("POST /api/workspaces/:wsId/open", () => {
  it("AC-03 · POST /api/workspaces/:wsId/open for a workspace the caller isn't in returns 404", async () => {
    const cookies = await sessionFor("priya@acme.test");
    const owner = await freshSession("owner");
    const other = await (await create(owner.cookies, "Elsewhere")).json();

    const response = await open(cookies, other.id);

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("workspace_not_found");
    const { data: priya } = await db
      .from("profile")
      .select("last_workspace_id")
      .eq("id", PRIYA)
      .single();
    expect(priya?.last_workspace_id).not.toBe(other.id);
  });

  it("AC-03 · a malformed workspace id returns 404 workspace_not_found", async () => {
    const cookies = await sessionFor("priya@acme.test");
    const response = await open(cookies, "not-a-uuid");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("workspace_not_found");
  });

  it("AC-03 · a member opening their own workspace gets 204", async () => {
    const user = await freshSession("member");
    const workspace = await (await create(user.cookies, "Mine")).json();
    const response = await open(user.cookies, workspace.id);
    expect(response.status).toBe(204);
  });

  it("returns 401 unauthenticated without a session", async () => {
    const response = await open([], ACME);
    expect(response.status).toBe(401);
  });
});
