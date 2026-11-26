import { describe, expect, it } from "vitest";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as signIn } from "@/app/api/auth/sign-in/route";
import { POST as updatePassword } from "@/app/api/auth/update-password/route";
import { messagesTo } from "./support/mail";
import { post, sessionCookies } from "./support/http";
import { createTestUser, unknownEmail } from "./support/users";

// docs/api.md §3.1, §5 · AC-40. Fresh users with random emails, so Supabase's per-user reset
// frequency and the seed never get in the way.

const reset = (email: string) => resetPassword(post("/api/auth/reset-password", { email }));

describe("POST /api/auth/reset-password", () => {
  it("AC-40 · reset-password returns the same 200 body for a known and an unknown email", async () => {
    const known = await createTestUser("forgetful");

    const [a, b] = [await reset(known.email), await reset(unknownEmail("ghost"))];

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await a.json()).toEqual(await b.json());
  });

  it("AC-40 · a reset email reaches the mail catcher for a known email only", async () => {
    const known = await createTestUser("resetter");
    const ghost = unknownEmail("nobody");

    await reset(known.email);
    await reset(ghost);

    const mail = await messagesTo(known.email);
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toMatch(/\/auth\/v1\/verify\?token=/);
    expect(mail[0].text).toContain("type=recovery");
    expect(await messagesTo(ghost, { timeoutMs: 1_500 })).toEqual([]);
  });

  it("returns 400 validation_failed for a malformed email", async () => {
    const response = await reset("not-an-email");
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("validation_failed");
  });
});

describe("POST /api/auth/update-password", () => {
  it("returns 401 unauthenticated without the session from the reset link", async () => {
    const response = await updatePassword(
      post("/api/auth/update-password", { password: "a-new-password" }),
    );
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthenticated");
  });

  it("AC-40 · sets a new password that signs in, and the old one no longer does", async () => {
    const user = await createTestUser("changer");
    const session = await signIn(
      post("/api/auth/sign-in", { email: user.email, password: user.password }),
    );
    const cookies = sessionCookies(session);

    const response = await updatePassword(
      post("/api/auth/update-password", { password: "brand-new-password" }, { cookies }),
    );

    expect(response.status).toBe(204);
    const fresh = await signIn(
      post("/api/auth/sign-in", { email: user.email, password: "brand-new-password" }),
    );
    expect(fresh.status).toBe(200);
    const stale = await signIn(
      post("/api/auth/sign-in", { email: user.email, password: user.password }),
    );
    expect(stale.status).toBe(400);
  });

  it("AC-40 · a password Supabase refuses returns 400 validation_failed with fields.password", async () => {
    const user = await createTestUser("weak");
    const cookies = sessionCookies(
      await signIn(post("/api/auth/sign-in", { email: user.email, password: user.password })),
    );

    for (const password of ["", "abc"]) {
      const response = await updatePassword(
        post("/api/auth/update-password", { password }, { cookies }),
      );
      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("validation_failed");
      expect(Object.keys(error.fields)).toContain("password");
    }
  });
});
