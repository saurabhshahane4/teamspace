import { describe, expect, it } from "vitest";
import { skeletonFor } from "./skeleton-kind";

// AC-101 · which placeholder a navigation shows while the next page loads.

const WS = "/w/b0000000-0000-4000-8000-000000000001";

describe("AC-101 · skeleton for a destination", () => {
  it("AC-101 c5 · a conversation, or one of the six list views", () => {
    expect(skeletonFor(`${WS}/c/c0000000-0000-4000-8000-000000000009`)).toBe("conversation");
    for (const view of ["activity", "unreads", "threads", "saved", "search", "scheduled"])
      expect(skeletonFor(`${WS}/${view}`)).toBe(view);
  });

  it("AC-101 c6 · anything else shows no placeholder (settings, browse, /w/:id, other sites)", () => {
    expect(skeletonFor(`${WS}/settings/profile`)).toBeNull();
    expect(skeletonFor(`${WS}/browse`)).toBeNull();
    expect(skeletonFor(WS)).toBeNull();
    expect(skeletonFor("/sign-in")).toBeNull();
    expect(skeletonFor(`${WS}/activity/extra`)).toBeNull();
  });
});
