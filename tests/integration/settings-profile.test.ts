import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as getAvatar } from "@/app/api/avatars/[userId]/route";
import { DELETE as deleteAvatar, POST as postAvatar } from "@/app/api/me/avatar/route";
import { PUT as putSchedule } from "@/app/api/me/dnd-schedule/route";
import { PATCH as patchPreferences } from "@/app/api/me/preferences/route";
import { PATCH as patchProfile } from "@/app/api/me/profile/route";
import { createServiceClient } from "@/lib/supabase/service";
import { APP_URL, params, send } from "./support/http";
import { addPerson, makeWorkspace, type Person } from "./support/workspace";

// Slice 14 · docs/api.md §3.7 · AC-66 (name, avatar), AC-67 (kinds, schedule), AC-68 (theme).
const db = createServiceClient(); // test-only: reads stored rows and objects

let owner: Person;
let colleague: Person;
let guest: Person;

beforeAll(async () => {
  const made = await makeWorkspace("profile14");
  owner = made.admin;
  colleague = await addPerson(made.ws, "colleague", "member");
  guest = await addPerson(made.ws, "guesty", "guest");
});

// A 1x1 PNG, a JPEG header and a WebP header: the server decides from the first bytes only.
const PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9,
]);
const WEBP = Uint8Array.from([
  ...Buffer.from("RIFF"),
  12,
  0,
  0,
  0,
  ...Buffer.from("WEBPVP8 "),
  0,
  0,
  0,
  0,
]);
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);

function uploadRequest(form: FormData, cookies: string[], origin = APP_URL) {
  return new NextRequest(new URL("/api/me/avatar", APP_URL), {
    method: "POST",
    headers: { origin, cookie: cookies.join("; ") },
    body: form,
  });
}
function upload(bytes: Uint8Array, type: string, who = owner, name = "me.png") {
  const form = new FormData();
  form.set("file", new File([bytes as BlobPart], name, { type }));
  return postAvatar(uploadRequest(form, who.cookies));
}
const profile = (body: unknown, who = owner) =>
  patchProfile(send("PATCH", "/api/me/profile", body, { cookies: who.cookies }));
const prefs = (body: unknown, who = owner) =>
  patchPreferences(send("PATCH", "/api/me/preferences", body, { cookies: who.cookies }));
const schedule = (body: unknown, who = owner) =>
  putSchedule(send("PUT", "/api/me/dnd-schedule", body, { cookies: who.cookies }));
const avatarOf = (target: string, who: Person | null) =>
  getAvatar(
    new NextRequest(new URL(`/api/avatars/${target}`, APP_URL), {
      headers: who ? { cookie: who.cookies.join("; ") } : {},
    }),
    params({ userId: target }),
  );
const stored = async (id: string) =>
  (
    await db
      .from("profile")
      .select(
        "display_name, avatar_path, avatar_updated_at, theme, density, notify_dms, notify_mentions, notify_replies",
      )
      .eq("id", id)
      .single()
  ).data!;

describe("PATCH /api/me/profile with displayName", () => {
  it("AC-66 c1 · saves a trimmed display name and returns it with title and time zone", async () => {
    const response = await profile({ displayName: "  Ananya R  ", title: "Designer" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ displayName: "Ananya R", title: "Designer" });
    expect((await stored(owner.id)).display_name).toBe("Ananya R");
  });

  it("AC-66 c1 · an empty name, 81 characters, null and a control character are 400; 80 is fine", async () => {
    for (const body of [
      { displayName: "   " },
      { displayName: "x".repeat(81) },
      { displayName: null },
      { displayName: "bad\u0007" },
    ]) {
      expect((await profile(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await profile({ displayName: "é".repeat(80) })).status).toBe(200);
    await profile({ displayName: "Ananya R" });
  });
});

describe("avatar", () => {
  it("AC-66 c2 · accepts PNG, JPEG and WebP, stores the object privately and sets the version", async () => {
    for (const [bytes, type] of [
      [PNG, "image/png"],
      [JPEG, "image/jpeg"],
      [WEBP, "image/webp"],
    ] as const) {
      const response = await upload(bytes, type);
      expect(response.status, type).toBe(200);
      expect(await response.json()).toEqual({ avatarUpdatedAt: expect.any(String) });
    }
    const row = await stored(owner.id);
    expect(row.avatar_path).toMatch(new RegExp(`^${owner.id}/[0-9a-f-]+\\.webp$`));
    const object = await db.storage.from("avatars").download(row.avatar_path!);
    expect(object.error).toBeNull();
    const listed = await db.storage.from("avatars").list(owner.id);
    expect(listed.data?.length).toBe(1); // the earlier pictures were removed
  });

  it("AC-66 c3 · the bytes decide, never the declared type: SVG and a text file named .png are refused", async () => {
    const svg = await upload(SVG, "image/png", owner, "evil.png");
    expect(svg.status).toBe(422);
    expect((await svg.json()).error.code).toBe("file_type_mismatch");
    const svgDeclared = await upload(SVG, "image/svg+xml", owner, "evil.svg");
    expect([400, 422]).toContain(svgDeclared.status);
    const text = await upload(new TextEncoder().encode("hello"), "image/png");
    expect(text.status).toBe(422);
    expect((await stored(owner.id)).avatar_path).toMatch(/\.webp$/); // unchanged
  });

  it("AC-66 c3 · a file over 5 MB is 413 file_too_large; no file is 400", async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    const response = await upload(big, "image/png");
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("file_too_large");
    expect((await postAvatar(uploadRequest(new FormData(), owner.cookies))).status).toBe(400);
  });

  it("AC-66 c4 · needs a signed-in person and a same-origin request", async () => {
    expect((await upload(PNG, "image/png", { ...owner, cookies: [] })).status).toBe(401);
    const foreign = await postAvatar(
      uploadRequest(new FormData(), owner.cookies, "https://evil.example"),
    );
    expect(foreign.status).toBe(403);
  });

  it("AC-66 c5 · a colleague is redirected to a signed link; a guest who shares nothing, and anonymous, aren't", async () => {
    const seen = await avatarOf(owner.id, colleague);
    expect(seen.status).toBe(302);
    expect(seen.headers.get("location")).toMatch(/\/storage\/v1\/object\/sign\/avatars\//);
    expect(seen.headers.get("cache-control")).toMatch(/private/);
    expect((await avatarOf(owner.id, owner)).status).toBe(302);
    expect((await avatarOf(owner.id, guest)).status).toBe(404); // AC-09: a guest sees only people in their channels
    expect((await avatarOf(owner.id, null)).status).toBe(401);
    expect((await avatarOf(crypto.randomUUID(), colleague)).status).toBe(404);
    expect((await avatarOf(colleague.id, owner)).status).toBe(404); // no avatar set
  });

  it("AC-66 c6 · removing it deletes the object and the link answers 404; removing again is fine", async () => {
    const path = (await stored(owner.id)).avatar_path!;
    const remove = () =>
      deleteAvatar(send("DELETE", "/api/me/avatar", undefined, { cookies: owner.cookies }));
    expect((await remove()).status).toBe(204);
    expect((await stored(owner.id)).avatar_path).toBeNull();
    expect((await db.storage.from("avatars").download(path)).error).not.toBeNull();
    expect((await avatarOf(owner.id, colleague)).status).toBe(404);
    expect((await remove()).status).toBe(204);
  });
});

describe("PATCH /api/me/preferences", () => {
  it("AC-68 c1 · saves theme and density, sets both cookies and returns the stored values", async () => {
    const response = await prefs({ theme: "dark", density: "compact" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ theme: "dark", density: "compact" });
    const cookies = response.headers.getSetCookie().join("\n");
    expect(cookies).toMatch(/ts-theme=dark/);
    expect(cookies).toMatch(/ts-density=compact/);
    expect(cookies).toMatch(/SameSite=lax/i);
    const row = await stored(owner.id);
    expect([row.theme, row.density]).toEqual(["dark", "compact"]);
  });

  it("AC-67 c2 · notification kinds default on and are saved per kind, without cookies", async () => {
    const before = await stored(owner.id);
    expect([before.notify_dms, before.notify_mentions, before.notify_replies]).toEqual([
      true,
      true,
      true,
    ]);
    const response = await prefs({ notifyReplies: false });
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join("\n")).not.toMatch(/ts-theme/);
    const after = await stored(owner.id);
    expect([after.notify_dms, after.notify_mentions, after.notify_replies]).toEqual([
      true,
      true,
      false,
    ]);
    expect([after.theme, after.density]).toEqual(["dark", "compact"]);
  });

  it("AC-68 c2 · an unknown value, an empty body and unknown keys are 400; signed-out is 401", async () => {
    for (const body of [
      { theme: "purple" },
      { density: "tiny" },
      {},
      { notifyDms: "yes" },
      { theme: "light", extra: 1 },
    ]) {
      expect((await prefs(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await prefs({ theme: "light" }, { ...owner, cookies: [] })).status).toBe(401);
  });
});

describe("PUT /api/me/dnd-schedule", () => {
  it("AC-67 c4 · saves days and times, including a window that crosses midnight", async () => {
    const body = { enabled: true, days: [1, 2, 3, 4, 5], start: "22:00", end: "07:00" };
    const response = await schedule(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(body);
    const row = (await db.from("dnd_schedule").select("*").eq("user_id", owner.id).single()).data!;
    expect([row.enabled, row.days, row.start_minute, row.end_minute]).toEqual([
      true,
      [1, 2, 3, 4, 5],
      1320,
      420,
    ]);
  });

  it("AC-67 c4 · bad shapes are 400 and leave the stored schedule alone", async () => {
    for (const body of [
      { enabled: true, days: [], start: "22:00", end: "07:00" },
      { enabled: true, days: [1], start: "09:00", end: "09:00" },
      { enabled: true, days: [7], start: "09:00", end: "10:00" },
      { enabled: true, days: [1, 1], start: "09:00", end: "10:00" },
      { enabled: true, days: [1], start: "9am", end: "10:00" },
      { enabled: true, days: [1], start: "24:00", end: "10:00" },
      { days: [1], start: "09:00", end: "10:00" },
    ]) {
      expect((await schedule(body)).status, JSON.stringify(body)).toBe(400);
    }
    const row = (
      await db.from("dnd_schedule").select("start_minute").eq("user_id", owner.id).single()
    ).data!;
    expect(row.start_minute).toBe(1320);
  });

  it("AC-67 c4 · switching it off keeps the row, and signed-out is 401", async () => {
    const off = { enabled: false, days: [1], start: "22:00", end: "07:00" };
    expect((await schedule(off)).status).toBe(200);
    expect(
      (await db.from("dnd_schedule").select("enabled").eq("user_id", owner.id).single()).data
        ?.enabled,
    ).toBe(false);
    expect((await schedule(off, { ...owner, cookies: [] })).status).toBe(401);
  });
});
