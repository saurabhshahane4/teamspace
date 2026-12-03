import { describe, expect, it } from "vitest";
import { homeUnread } from "./home-unread";
import { RAIL_ENTRIES, workspaceInitial, type RailMarks } from "./rail-entries";

// docs/plans/slice-16.md §3.4 · AC-82 the rail is built from a list of entries.

const ws = "w1";
const none: RailMarks = { homeUnread: false, activityCount: 0, unreadsCount: 0, threadsCount: 0 };
const entry = (id: string) => RAIL_ENTRIES.find((e) => e.id === id)!;

describe("AC-82 · app rail entries", () => {
  it("AC-82 c1 · AC-89 c1 · Home, Activity, Unreads, Threads and Saved, in that order", () => {
    expect(RAIL_ENTRIES.map((e) => e.label)).toEqual([
      "Home",
      "Activity",
      "Unreads",
      "Threads",
      "Saved",
    ]);
    expect(RAIL_ENTRIES.map((e) => e.href(ws, "/w/w1/c/c1"))).toEqual([
      "/w/w1/c/c1",
      "/w/w1/activity",
      "/w/w1/unreads",
      "/w/w1/threads",
      "/w/w1/saved",
    ]);
    expect(entry("unreads").isActive("/w/w1/unreads", ws)).toBe(true);
    expect(entry("threads").isActive("/w/w1/threads", ws)).toBe(true);
    expect(entry("threads").isActive("/w/w1/unreads", ws)).toBe(false);
  });

  it("AC-89 c1 · Unreads and Threads show their counts, nothing at zero", () => {
    const marks = { ...none, unreadsCount: 2, threadsCount: 5 };
    expect(entry("unreads").mark(marks)).toEqual({ kind: "count", count: 2 });
    expect(entry("threads").mark(marks)).toEqual({ kind: "count", count: 5 });
    expect(entry("unreads").mark(none)).toBeNull();
    expect(entry("threads").mark(none)).toBeNull();
  });

  it("AC-82 c6 · Home links straight to the conversation it gets, never /w/:id (a redirect)", () => {
    expect(entry("home").href(ws, "/w/w1/c/general")).toBe("/w/w1/c/general");
    // Not in any channel: /w/:id is the empty state then, not a redirect.
    expect(entry("home").href(ws, "/w/w1")).toBe("/w/w1");
  });

  it("AC-82 c1 · Home is current on the workspace page and on any conversation", () => {
    expect(entry("home").isActive("/w/w1", ws)).toBe(true);
    expect(entry("home").isActive("/w/w1/c/c1", ws)).toBe(true);
    expect(entry("home").isActive("/w/w1/activity", ws)).toBe(false);
    expect(entry("activity").isActive("/w/w1/activity", ws)).toBe(true);
    expect(entry("saved").isActive("/w/w1/saved", ws)).toBe(true);
    expect(entry("saved").isActive("/w/w1/search", ws)).toBe(false);
  });

  it("AC-111 c1 · at tablet width the rail's Home is current on the Home and DMs tab pages too", () => {
    expect(entry("home").isActive("/w/w1/home", ws)).toBe(true);
    expect(entry("home").isActive("/w/w1/dms", ws)).toBe(true);
    expect(entry("home").isActive("/w/w1/you", ws)).toBe(false);
  });

  it("AC-82 c2 · unread marks: a dot on Home, the count on Activity, none on Saved", () => {
    expect(RAIL_ENTRIES.map((e) => e.mark(none))).toEqual([null, null, null, null, null]);
    const marks = { ...none, homeUnread: true, activityCount: 3 };
    expect(entry("home").mark(marks)).toEqual({ kind: "dot" });
    expect(entry("activity").mark(marks)).toEqual({ kind: "count", count: 3 });
    expect(entry("saved").mark(marks)).toBeNull();
  });

  it("AC-82 c2 · Home is unread for an unmuted unread conversation or any unseen mention", () => {
    const muted = new Set(["c2"]);
    expect(homeUnread({ c1: 0, c2: 4 }, { c1: 0, c2: 0 }, muted)).toBe(false);
    expect(homeUnread({ c1: 1, c2: 0 }, {}, muted)).toBe(true);
    // A mention in a muted channel still counts (AC-53).
    expect(homeUnread({ c2: 4 }, { c2: 1 }, muted)).toBe(true);
    expect(homeUnread({}, {}, muted)).toBe(false);
  });

  it("AC-82 c3 · entries have unique ids (extension point E-2)", () => {
    expect(new Set(RAIL_ENTRIES.map((e) => e.id)).size).toBe(RAIL_ENTRIES.length);
  });

  it("AC-82 c1 · the workspace tile shows its first letter or digit", () => {
    expect(workspaceInitial("acme")).toBe("A");
    expect(workspaceInitial("  #42 crew")).toBe("4");
    expect(workspaceInitial("Ünited")).toBe("Ü");
    expect(workspaceInitial("")).toBe("?");
  });
});
