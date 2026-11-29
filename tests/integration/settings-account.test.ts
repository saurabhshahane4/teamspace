import { beforeAll, describe, expect, it } from "vitest";
import { POST as changePassword } from "@/app/api/me/password/route";
import { POST as revokeOthers } from "@/app/api/me/sessions/revoke-others/route";
import { createServiceClient } from "@/lib/supabase/service";
import { SEED_PASSWORD, send, sessionFor } from "./support/http";
import { addPerson, makeWorkspace, type Person } from "./support/workspace";

// Slice 14 · docs/api.md §3.1 · AC-69 and Q-S14-14. Each person is made for the test. Sign-ins are
// few on purpose: local Auth allows 30 per 5 minutes per IP.
const db = createServiceClient(); // test-only: audit rows

let person: Person;
const NEW_PASSWORD = "a-much-longer-new-password-1";

beforeAll(async () => {
  const made = await makeWorkspace("account14");
  person = await addPerson(made.ws, "changer", "member");
});

const change = (body: unknown, who = person) =>
  changePassword(send("POST", "/api/me/password", body, { cookies: who.cookies }));
const auditRows = async () =>
  (
    await db
      .from("audit_event")
      .select("action, outcome, reason, metadata, actor_id, request_id")
      .eq("actor_id", person.id)
      .like("action", "account.%")
  ).data ?? [];

describe("POST /api/me/password", () => {
  it("AC-69 c1 · a wrong current password is 400 invalid_credentials on the field, audited, and changes nothing", async () => {
    const response = await change({
      currentPassword: "not-the-password",
      newPassword: NEW_PASSWORD,
    });
    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("invalid_credentials");
    expect(error.fields).toHaveProperty("currentPassword");
    const rows = (await auditRows()).filter((row) => row.action === "account.password_failed");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: "denied", reason: "invalid_credentials" });
    expect(await sessionFor(person.email)).not.toHaveLength(0); // still the old password
  });

  it("AC-69 c2 · no password, old or new, appears in any audit row", async () => {
    const text = JSON.stringify(await auditRows());
    expect(text).not.toContain("not-the-password");
    expect(text).not.toContain(NEW_PASSWORD);
    expect(text).not.toContain(SEED_PASSWORD);
  });

  it("AC-69 c3 · a weak new password, a missing field and unknown keys are 400 validation_failed", async () => {
    for (const body of [
      { currentPassword: SEED_PASSWORD, newPassword: "short" },
      { currentPassword: SEED_PASSWORD },
      { newPassword: NEW_PASSWORD },
      { currentPassword: SEED_PASSWORD, newPassword: SEED_PASSWORD },
      { currentPassword: SEED_PASSWORD, newPassword: NEW_PASSWORD, extra: 1 },
    ]) {
      const response = await change(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await response.json()).error.code).toBe("validation_failed");
    }
  });

  it("AC-69 c4 · needs a signed-in person", async () => {
    const response = await change(
      { currentPassword: SEED_PASSWORD, newPassword: NEW_PASSWORD },
      { ...person, cookies: [] },
    );
    expect(response.status).toBe(401);
  });

  it("AC-69 c5 · five failures in 15 minutes answer 429 rate_limited with retryAfter, even for the right password", async () => {
    const limited = await makeWorkspace("limited14");
    const rows = Array.from({ length: 5 }, (_, i) => ({
      workspace_id: limited.ws,
      actor_id: limited.admin.id,
      action: "account.password_failed",
      outcome: "denied" as const,
      target_type: "account",
      reason: "invalid_credentials",
      request_id: `seed-${i}`,
    }));
    expect((await db.from("audit_event").insert(rows)).error).toBeNull();
    const response = await change(
      { currentPassword: SEED_PASSWORD, newPassword: NEW_PASSWORD },
      limited.admin,
    );
    expect(response.status).toBe(429);
    const { error } = await response.json();
    expect(error.code).toBe("rate_limited");
    expect(error.retryAfter).toBeGreaterThan(0);
    expect(await sessionFor(limited.admin.email)).not.toHaveLength(0); // the password is unchanged
  });

  it("AC-69 c6 · the right current password sets the new one, keeps this session, signs out the others and is audited", async () => {
    const other = await sessionFor(person.email); // a second device
    const response = await change({ currentPassword: SEED_PASSWORD, newPassword: NEW_PASSWORD });
    expect(response.status).toBe(204);
    await expect(sessionFor(person.email)).rejects.toThrow(); // the old password no longer works
    const rows = await auditRows();
    expect(
      rows.some((row) => row.action === "account.password_changed" && row.outcome === "allowed"),
    ).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(NEW_PASSWORD);
    // this session still works, the other device's doesn't
    expect(
      (
        await revokeOthers(
          send("POST", "/api/me/sessions/revoke-others", undefined, { cookies: person.cookies }),
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await revokeOthers(
          send("POST", "/api/me/sessions/revoke-others", undefined, { cookies: other }),
        )
      ).status,
    ).toBe(401);
  });
});

describe("POST /api/me/sessions/revoke-others", () => {
  it("AC-69 c7 · answers 204 and is audited; the other device is signed out; signed-out is 401", async () => {
    const made = await makeWorkspace("revoke14");
    const second = await sessionFor(made.admin.email);
    const call = (cookies: string[]) =>
      revokeOthers(send("POST", "/api/me/sessions/revoke-others", undefined, { cookies }));
    expect((await call(made.admin.cookies)).status).toBe(204);
    const rows = await db
      .from("audit_event")
      .select("action")
      .eq("actor_id", made.admin.id)
      .eq("action", "account.sessions_revoked");
    expect(rows.data).toHaveLength(1);
    expect((await call(second)).status).toBe(401);
    expect((await call(made.admin.cookies)).status).toBe(204);
    expect((await call([])).status).toBe(401);
  });
});
