import { describe, expect, it } from "vitest";
import { isAllowedOrigin } from "./origin";

const request = (origin?: string) =>
  new Request("http://localhost:3000/api/auth/sign-in", {
    method: "POST",
    headers: origin ? { origin } : {},
  });

describe("isAllowedOrigin (docs/api.md §1, CSRF)", () => {
  it("allows the app's own origin", () => {
    expect(isAllowedOrigin(request("http://localhost:3000"))).toBe(true);
  });

  it("rejects a missing, foreign or look-alike origin", () => {
    expect(isAllowedOrigin(request())).toBe(false);
    expect(isAllowedOrigin(request("https://evil.example"))).toBe(false);
    expect(isAllowedOrigin(request("http://localhost:3000.evil.example"))).toBe(false);
    expect(isAllowedOrigin(request("null"))).toBe(false);
  });

  it("allows the configured app URL", () => {
    expect(isAllowedOrigin(request("https://app.example"), "https://app.example/")).toBe(true);
  });
});
