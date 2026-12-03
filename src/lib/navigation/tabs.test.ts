import { describe, expect, it } from "vitest";
import { backTarget, recordTab, tabHref, tabOf, TABS } from "./tabs";

const WS = "ws-1";

describe("phone tabs (AC-110, AC-112, ADR-0029)", () => {
  it("AC-110 c1 · four tabs in order: Home, DMs, Activity, You", () => {
    expect(TABS.map((tab) => tab.label)).toEqual(["Home", "DMs", "Activity", "You"]);
    expect(TABS.map((tab) => tabHref(WS, tab.id))).toEqual([
      "/w/ws-1/home",
      "/w/ws-1/dms",
      "/w/ws-1/activity",
      "/w/ws-1/you",
    ]);
  });

  it("AC-110 c2 · only the four tab roots are tabs; everything else is a pushed screen", () => {
    expect(tabOf("/w/ws-1/home", WS)).toBe("home");
    expect(tabOf("/w/ws-1/dms", WS)).toBe("dms");
    expect(tabOf("/w/ws-1/activity", WS)).toBe("activity");
    expect(tabOf("/w/ws-1/you", WS)).toBe("you");
    expect(tabOf("/w/ws-1/home/", WS)).toBe("home");
    for (const pushed of [
      "/w/ws-1",
      "/w/ws-1/c/abc",
      "/w/ws-1/unreads",
      "/w/ws-1/threads",
      "/w/ws-1/saved",
      "/w/ws-1/scheduled",
      "/w/ws-1/search",
      "/w/ws-1/browse",
      "/w/ws-1/invite",
      "/w/ws-1/settings/profile",
      "/w/ws-1/activity/more",
      "/w/other/home",
      "/sign-in",
    ]) {
      expect(tabOf(pushed, WS), pushed).toBeNull();
    }
  });

  it("AC-112 c1 · Back goes to the last tab visited in this workspace, else Home", () => {
    expect(backTarget({}, WS)).toEqual({
      tab: "home",
      href: "/w/ws-1/home",
      label: "Back to Home",
    });
    const visited = recordTab(recordTab({}, "/w/ws-1/dms", WS), "/w/ws-1/c/abc", WS);
    expect(backTarget(visited, WS)).toEqual({
      tab: "dms",
      href: "/w/ws-1/dms",
      label: "Back to DMs",
    });
    const later = recordTab(visited, "/w/ws-1/activity", WS);
    expect(backTarget(later, WS).label).toBe("Back to Activity");
    // Another workspace's tabs don't count here.
    expect(backTarget(recordTab({}, "/w/other/you", "other"), WS).tab).toBe("home");
  });

  it("AC-112 c2 · recording a pushed screen leaves the last tab as it was (same object)", () => {
    const visited = recordTab({}, "/w/ws-1/you", WS);
    expect(recordTab(visited, "/w/ws-1/settings/profile", WS)).toBe(visited);
    expect(recordTab(visited, "/w/ws-1/you", WS)).toBe(visited);
  });
});
