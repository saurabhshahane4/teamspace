import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PATCH as patchProfile } from "@/app/api/me/profile/route";
import { DELETE as clearStatus, PUT as putStatus } from "@/app/api/me/status/route";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 13 (docs/plans/slice-13.md §3.2) · PATCH /api/me/profile and PUT, DELETE /api/me/status
// (docs/api.md §3.7). AC-58, AC-59. The person is a workspace member made for the test, so the
// seed users' rows aren't touched.

const db = createServiceClient(); // test-only: reads the stored rows the API doesn't return
let person: { id: string; cookies: string[] };

beforeAll(async () => {
  const user = await createTestUser("profiler");
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (error) throw error;
  person = { id: user.id, cookies: await sessionFor(user.email) };
});

afterAll(async () => {
  await db.from("user_status").delete().eq("user_id", person.id);
});

const profile = (body: unknown, cookies = person.cookies) =>
  patchProfile(send("PATCH", "/api/me/profile", body, { cookies }));
const status = (body: unknown, cookies = person.cookies) =>
  putStatus(send("PUT", "/api/me/status", body, { cookies }));
const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();
const storedProfile = async () =>
  (await db.from("profile").select("title, time_zone").eq("id", person.id).single()).data;
const storedStatus = async () =>
  (
    await db
      .from("user_status")
      .select("emoji, text, clear_at")
      .eq("user_id", person.id)
      .maybeSingle()
  ).data;

describe("PATCH /api/me/profile", () => {
  it("AC-59 c1 · saves a trimmed title and a known time zone, and returns them", async () => {
    const response = await profile({ title: "  Staff engineer ", timeZone: "Asia/Kolkata" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      displayName: "profiler",
      title: "Staff engineer",
      timeZone: "Asia/Kolkata",
    });
    expect(await storedProfile()).toEqual({ title: "Staff engineer", time_zone: "Asia/Kolkata" });
  });

  it("AC-59 c1 · a missing key is unchanged; null (or an empty title) clears", async () => {
    expect((await profile({ title: "Lead" })).status).toBe(200);
    expect(await storedProfile()).toEqual({ title: "Lead", time_zone: "Asia/Kolkata" });
    expect((await profile({ timeZone: null })).status).toBe(200);
    expect(await storedProfile()).toEqual({ title: "Lead", time_zone: null });
    expect((await profile({ title: "   " })).status).toBe(200);
    expect(await storedProfile()).toEqual({ title: null, time_zone: null });
  });

  it("AC-59 c2 · an unknown time zone, a title over 80 characters, an empty patch and unknown keys are 400", async () => {
    for (const body of [
      { timeZone: "Mars/Olympus" },
      { timeZone: "not a zone" },
      { title: "t".repeat(81) },
      { title: "bad\u0007bell" },
      {},
      { email: "someone@else.test" },
      { title: "ok", extra: 1 },
      { timeZone: 5 },
    ]) {
      const response = await profile(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
    expect((await profile({ title: "t".repeat(80) })).status).toBe(200);
  });

  it("AC-59 c3 · needs a signed-in person and a same-origin request", async () => {
    const anonymous = await profile({ title: "x" }, []);
    expect(anonymous.status).toBe(401);
    const foreign = await patchProfile(
      send(
        "PATCH",
        "/api/me/profile",
        { title: "x" },
        { cookies: person.cookies, headers: { origin: "https://evil.example" } },
      ),
    );
    expect(foreign.status).toBe(403);
    expect((await foreign.json()).error.code).toBe("forbidden_origin");
  });
});

describe("PUT and DELETE /api/me/status", () => {
  it("AC-58 c1 · saves an emoji, text and an end, and DELETE clears it (idempotent)", async () => {
    const clearAt = inAnHour();
    const response = await status({ emoji: "🌴", text: "  On holiday ", clearAt });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ emoji: "🌴", text: "On holiday", clearAt });
    expect(await storedStatus()).toMatchObject({ emoji: "🌴", text: "On holiday" });

    const replaced = await status({ emoji: "☕", text: "", clearAt: null });
    expect(replaced.status).toBe(200);
    expect(await storedStatus()).toMatchObject({ emoji: "☕", text: "", clear_at: null });

    expect(
      (await clearStatus(send("DELETE", "/api/me/status", undefined, { cookies: person.cookies })))
        .status,
    ).toBe(204);
    expect(await storedStatus()).toBeNull();
    expect(
      (await clearStatus(send("DELETE", "/api/me/status", undefined, { cookies: person.cookies })))
        .status,
    ).toBe(204);
  });

  it("AC-58 c2 · text over 100 characters, a missing or non-emoji emoji, and a bad end are 400", async () => {
    const cases: unknown[] = [
      { emoji: "🌴", text: "x".repeat(101), clearAt: null },
      { emoji: "", text: "x", clearAt: null },
      { emoji: "a", text: "x", clearAt: null },
      { emoji: "👍👍", text: "x", clearAt: null },
      { text: "x", clearAt: null },
      { emoji: "🌴", text: "x", clearAt: new Date(Date.now() - 60_000).toISOString() },
      { emoji: "🌴", text: "x", clearAt: new Date(Date.now() + 9 * 86_400_000).toISOString() },
      { emoji: "🌴", text: "x", clearAt: "tomorrow" },
      { emoji: "🌴", text: "x", clearAt: null, extra: true },
    ];
    for (const body of cases) {
      const response = await status(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
    expect(await storedStatus()).toBeNull();
    expect((await status({ emoji: "🌴", text: "x".repeat(100), clearAt: null })).status).toBe(200);
  });

  it("AC-58 c3 · needs a signed-in person; a status is only ever the caller's own", async () => {
    expect((await status({ emoji: "🌴", text: "x", clearAt: null }, [])).status).toBe(401);
    const other = await sessionFor("priya@acme.test");
    expect((await status({ emoji: "🎯", text: "mine", clearAt: null }, other)).status).toBe(200);
    // The route takes no user id: the row written is the caller's, and ours is untouched.
    expect((await storedStatus())?.emoji).toBe("🌴");
    await clearStatus(send("DELETE", "/api/me/status", undefined, { cookies: other }));
  });
});
