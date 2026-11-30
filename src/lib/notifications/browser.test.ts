import { describe, expect, it } from "vitest";
import { lowestWins } from "./claim";
import { FocusTracker } from "./focus";
import {
  dismissPrompt,
  promptDismissed,
  readPref,
  shouldPrompt,
  writePref,
  type StorageLike,
} from "./settings";

// AC-52 · the browser-side pieces of notifications that don't need a browser (ADR-0019).
function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe("opt-in settings", () => {
  it("AC-52 c2 · starts unanswered, and is kept per person", () => {
    const storage = memory();
    expect(readPref(storage, "u1")).toBeNull();
    writePref(storage, "u1", "on");
    expect(readPref(storage, "u1")).toBe("on");
    expect(readPref(storage, "u2")).toBeNull();
    writePref(storage, "u1", "off");
    expect(readPref(storage, "u1")).toBe("off");
  });

  it("AC-52 c2 · ignores a value that isn't on or off", () => {
    const storage = memory();
    storage.setItem("teamspace:notifications:u1", "maybe");
    expect(readPref(storage, "u1")).toBeNull();
  });

  it("AC-52 c2 · works without storage (private windows): nothing is kept, nothing throws", () => {
    expect(readPref(null, "u1")).toBeNull();
    expect(() => writePref(null, "u1", "on")).not.toThrow();
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readPref(broken, "u1")).toBeNull();
    expect(() => writePref(broken, "u1", "on")).not.toThrow();
    expect(promptDismissed(broken, "u1")).toBe(false);
  });

  it("AC-52 c2 · remembers 'Not now' per person", () => {
    const storage = memory();
    expect(promptDismissed(storage, "u1")).toBe(false);
    dismissPrompt(storage, "u1");
    expect(promptDismissed(storage, "u1")).toBe(true);
    expect(promptDismissed(storage, "u2")).toBe(false);
  });
});

describe("shouldPrompt", () => {
  const ask = { permission: "default", pref: null, dismissed: false } as const;

  it("AC-52 c2 · asks while nothing was answered and the browser hasn't blocked it", () => {
    expect(shouldPrompt(ask)).toBe(true);
    expect(shouldPrompt({ ...ask, permission: "granted" })).toBe(true); // granted earlier, not opted in here
  });

  it("AC-52 c2 · stops once the person answered, dismissed it, or the browser can't or won't", () => {
    expect(shouldPrompt({ ...ask, pref: "on" })).toBe(false);
    expect(shouldPrompt({ ...ask, pref: "off" })).toBe(false);
    expect(shouldPrompt({ ...ask, dismissed: true })).toBe(false);
    expect(shouldPrompt({ ...ask, permission: "denied" })).toBe(false);
    expect(shouldPrompt({ ...ask, permission: "unsupported" })).toBe(false);
  });
});

describe("FocusTracker", () => {
  it("AC-52 c3 · knows another tab has focus until it loses it", () => {
    const tracker = new FocusTracker(40_000);
    expect(tracker.otherFocused(0)).toBe(false);
    tracker.report("tab-b", true, 0);
    expect(tracker.otherFocused(1_000)).toBe(true);
    tracker.report("tab-b", false, 2_000);
    expect(tracker.otherFocused(3_000)).toBe(false);
  });

  it("AC-52 c3 · stops believing a tab that went quiet (a crash leaves no 'blurred' message)", () => {
    const tracker = new FocusTracker(40_000);
    tracker.report("tab-b", true, 0);
    expect(tracker.otherFocused(39_000)).toBe(true);
    expect(tracker.otherFocused(41_000)).toBe(false);
    tracker.report("tab-b", true, 41_000); // a heartbeat revives it
    expect(tracker.otherFocused(42_000)).toBe(true);
  });
});

describe("lowestWins", () => {
  it("AC-52 c4 · the tab with the lowest id among those that claimed shows the notification", () => {
    expect(lowestWins("a", [])).toBe(true);
    expect(lowestWins("a", ["b", "c"])).toBe(true);
    expect(lowestWins("b", ["a", "c"])).toBe(false);
    expect(lowestWins("c", ["a", "b"])).toBe(false);
  });
});
