import { describe, expect, it } from "vitest";
import { SignInInput } from "./auth";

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
