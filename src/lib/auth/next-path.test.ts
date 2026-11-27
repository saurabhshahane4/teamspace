import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("keeps a path on this app", () => {
    expect(safeNextPath("/reset-password")).toBe("/reset-password");
  });
  it.each([null, "", "https://evil.test/", "//evil.test", "/\\evil.test", "reset-password"])(
    "falls back to / for %s",
    (next) => {
      expect(safeNextPath(next)).toBe("/");
    },
  );
});
