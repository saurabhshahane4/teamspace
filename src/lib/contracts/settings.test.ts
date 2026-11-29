import { describe, expect, it } from "vitest";
import {
  ChangePasswordBody,
  DndScheduleBody,
  MemberChangeBody,
  MembersQuery,
  RenameWorkspaceBody,
  UpdatePreferencesBody,
} from "./settings";
import { UpdateProfileBody } from "./profile";

// AC-65 to AC-72 · the request bodies of the settings routes (docs/api.md §3.1, §3.2, §3.7).

describe("UpdateProfileBody (displayName)", () => {
  it("AC-66 c1 · trims a display name and accepts 1 to 80 characters", () => {
    expect(UpdateProfileBody.parse({ displayName: "  Ananya " })).toEqual({
      displayName: "Ananya",
    });
    expect(UpdateProfileBody.safeParse({ displayName: "x".repeat(80) }).success).toBe(true);
    for (const bad of ["", "   ", "x".repeat(81), null, 5, "bad\u0007"])
      expect(UpdateProfileBody.safeParse({ displayName: bad }).success, String(bad)).toBe(false);
  });
});

describe("UpdatePreferencesBody", () => {
  it("AC-68 c1 · takes theme, density and the three kinds, at least one", () => {
    expect(UpdatePreferencesBody.parse({ theme: "dark", notifyReplies: false })).toEqual({
      theme: "dark",
      notifyReplies: false,
    });
    expect(UpdatePreferencesBody.safeParse({}).success).toBe(false);
    expect(UpdatePreferencesBody.safeParse({ theme: "blue" }).success).toBe(false);
    expect(UpdatePreferencesBody.safeParse({ density: "huge" }).success).toBe(false);
    expect(UpdatePreferencesBody.safeParse({ notifyDms: "true" }).success).toBe(false);
    expect(UpdatePreferencesBody.safeParse({ theme: "dark", extra: 1 }).success).toBe(false);
  });
});

describe("DndScheduleBody", () => {
  const ok = { enabled: true, days: [1, 2], start: "22:00", end: "07:00" };
  it("AC-67 c4 · accepts a window, including one across midnight", () => {
    expect(DndScheduleBody.parse(ok)).toEqual(ok);
    expect(DndScheduleBody.safeParse({ ...ok, enabled: false, days: [] }).success).toBe(true);
  });
  it("AC-67 c4 · refuses no days when on, equal times, bad days and bad times", () => {
    for (const bad of [
      { ...ok, days: [] },
      { ...ok, start: "07:00" },
      { ...ok, days: [0, 7] },
      { ...ok, days: [1, 1] },
      { ...ok, days: [1.5] },
      { ...ok, start: "7:00" },
      { ...ok, end: "24:00" },
      { ...ok, extra: 1 },
    ])
      expect(DndScheduleBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("ChangePasswordBody", () => {
  it("AC-69 c3 · needs both passwords, a different and long enough new one, and no extra keys", () => {
    expect(
      ChangePasswordBody.safeParse({
        currentPassword: "old-password-1",
        newPassword: "new-password-12",
      }).success,
    ).toBe(true);
    for (const bad of [
      { currentPassword: "", newPassword: "new-password-12" },
      { currentPassword: "old-password-1", newPassword: "short" },
      { currentPassword: "same-password-1", newPassword: "same-password-1" },
      { currentPassword: "old-password-1" },
      { currentPassword: "old-password-1", newPassword: "new-password-12", x: 1 },
      { currentPassword: "a".repeat(300), newPassword: "new-password-12" },
    ])
      expect(ChangePasswordBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("RenameWorkspaceBody", () => {
  it("AC-70 c2 · trims and takes 1 to 80 characters", () => {
    expect(RenameWorkspaceBody.parse({ name: "  Acme  " })).toEqual({ name: "Acme" });
    for (const bad of ["", "   ", "x".repeat(81)])
      expect(RenameWorkspaceBody.safeParse({ name: bad }).success).toBe(false);
    expect(RenameWorkspaceBody.safeParse({ name: "ok", x: 1 }).success).toBe(false);
  });
});

describe("MemberChangeBody and MembersQuery", () => {
  it("AC-71 c6 · exactly one of role (member, admin) or status (active, deactivated)", () => {
    expect(MemberChangeBody.parse({ role: "admin" })).toEqual({ role: "admin" });
    expect(MemberChangeBody.parse({ status: "deactivated" })).toEqual({ status: "deactivated" });
    for (const bad of [
      {},
      { role: "guest" },
      { role: "owner" },
      { status: "invited" },
      { role: "admin", status: "active" },
      { role: "admin", x: 1 },
    ])
      expect(MemberChangeBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
  it("AC-71 c2 · q is optional and at most 80 characters", () => {
    expect(MembersQuery.parse({})).toEqual({});
    expect(MembersQuery.parse({ q: "  pri " })).toEqual({ q: "pri" });
    expect(MembersQuery.safeParse({ q: "x".repeat(81) }).success).toBe(false);
  });
});
