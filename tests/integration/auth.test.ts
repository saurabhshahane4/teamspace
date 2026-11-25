import { describe, expect, it } from "vitest";
import { POST as signIn } from "@/app/api/auth/sign-in/route";
import { POST as signOut } from "@/app/api/auth/sign-out/route";
import { ACME, GENERAL, SEED_PASSWORD, post, sessionCookies } from "./support/http";

// docs/api.md §3.1, ADR-0006. Route handlers are called directly with a Request, against the
// local Supabase stack and its seed users (docs/data-model.md §9).

async function signInAs(email: string, password = SEED_PASSWORD) {
  return signIn(post("/api/auth/sign-in", { email, password }));
}

describe("POST /api/auth/sign-in", () => {
  it("AC-01 · signs in a seed user and sets a session cookie", async () => {
    const response = await signInAs("priya@acme.test");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ redirectTo: `/w/${ACME}/c/${GENERAL}` });
    const cookies = sessionCookies(response);
    expect(cookies.some((cookie) => /^sb-[^=]+-auth-token(\.\d+)?=/.test(cookie))).toBe(true);
    expect(response.headers.get("x-request-id")).toMatch(/\S+/);
  });

  it("AC-02 · same error for unknown email and wrong password", async () => {
    const unknown = await signInAs("nobody@acme.test", "whatever-password");
    const wrong = await signInAs("priya@acme.test", "not-the-password");

    for (const response of [unknown, wrong]) {
      expect(response.status).toBe(400);
      expect(sessionCookies(response)).toEqual([]);
    }
    const [a, b] = [await unknown.json(), await wrong.json()];
    expect(a.error.code).toBe("invalid_credentials");
    expect(a.error.message).toBe("Email or password is incorrect");
    expect({ ...a.error, requestId: null }).toEqual({ ...b.error, requestId: null });
  });

  it("returns 400 validation_failed with fields for a malformed body", async () => {
    const response = await signIn(post("/api/auth/sign-in", { email: "not-an-email", extra: 1 }));

    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("validation_failed");
    expect(Object.keys(error.fields)).toEqual(expect.arrayContaining(["email", "password"]));
  });

  it("returns 403 forbidden_origin when the Origin header is foreign", async () => {
    const request = post(
      "/api/auth/sign-in",
      { email: "priya@acme.test", password: SEED_PASSWORD },
      { headers: { origin: "https://evil.example" } },
    );
    const response = await signIn(request);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden_origin");
    expect(sessionCookies(response)).toEqual([]);
  });
});

describe("POST /api/auth/sign-out", () => {
  it("401 unauthenticated without a session", async () => {
    const response = await signOut(post("/api/auth/sign-out"));

    expect(response.status).toBe(401);
    const { error } = await response.json();
    expect(error.code).toBe("unauthenticated");
    expect(error.requestId).toBe(response.headers.get("x-request-id"));
  });

  it("signs out a signed-in user and clears the session cookie", async () => {
    const cookies = sessionCookies(await signInAs("vikram@acme.test"));

    const response = await signOut(post("/api/auth/sign-out", undefined, { cookies }));

    expect(response.status).toBe(204);
    const cleared = response.headers.getSetCookie().filter((c) => /-auth-token/.test(c));
    expect(cleared.length).toBeGreaterThan(0);
    expect(cleared.every((c) => /max-age=0\b/i.test(c))).toBe(true);
  });
});
