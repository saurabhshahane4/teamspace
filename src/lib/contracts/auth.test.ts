import { describe, expect, it } from "vitest";
import { ResetPasswordBody, SignInInput, UpdatePasswordBody } from "./auth";

describe("SignInInput", () => {
  it("accepts an email and a password", () => {
    const parsed = SignInInput.parse({ email: " Priya@Acme.test ", password: "secret" });
    expect(parsed).toEqual({ email: "priya@acme.test", password: "secret" });
  });

  it("rejects a missing password, a malformed email and unknown fields", () => {
    expect(SignInInput.safeParse({ email: "priya@acme.test" }).success).toBe(false);
    expect(SignInInput.safeParse({ email: "priya", password: "x" }).success).toBe(false);
    expect(
      SignInInput.safeParse({ email: "priya@acme.test", password: "x", remember: true }).success,
    ).toBe(false);
  });
});

describe("ResetPasswordBody", () => {
  it("AC-40 · takes one email, trimmed and lowercased", () => {
    expect(ResetPasswordBody.parse({ email: " Priya@Acme.test " })).toEqual({
      email: "priya@acme.test",
    });
    expect(ResetPasswordBody.safeParse({ email: "priya" }).success).toBe(false);
    expect(ResetPasswordBody.safeParse({ email: "priya@acme.test", next: "/x" }).success).toBe(
      false,
    );
  });
});

describe("UpdatePasswordBody", () => {
  it("AC-40 · takes a non-empty password, the same rule as sign-in", () => {
    expect(UpdatePasswordBody.parse({ password: "secret" })).toEqual({ password: "secret" });
    expect(UpdatePasswordBody.safeParse({ password: "" }).success).toBe(false);
    expect(UpdatePasswordBody.safeParse({}).success).toBe(false);
  });
});
