import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isTokenShape, newInvitationToken, tokenHashParam } from "./token";

// ADR-0009: 256-bit random tokens; only the SHA-256 hash reaches SQL.
describe("invitation tokens", () => {
  it("AC-28 · are 256-bit, base64url, and different every time", () => {
    const a = newInvitationToken();
    const b = newInvitationToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(a).not.toBe(b);
    expect(isTokenShape(a)).toBe(true);
  });

  it("AC-38 · rejects anything that isn't a token's shape", () => {
    for (const value of ["", "short", "A".repeat(44), `${"A".repeat(42)}=`, `${"A".repeat(42)}/`])
      expect(isTokenShape(value)).toBe(false);
  });

  it("AC-28 · hash the token text with SHA-256, as a bytea hex literal for rpc()", () => {
    const token = "A".repeat(43);
    const hex = createHash("sha256").update(token).digest("hex");
    expect(tokenHashParam(token)).toBe(`\\x${hex}`);
  });
});
