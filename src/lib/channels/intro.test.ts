import { describe, expect, it } from "vitest";
import type { ChannelView } from "@/lib/contracts/channels";
import { createdLine, introActions, introTitle, listNames } from "./intro";

// AC-98 · the conversation intro at the very start of the history.

const ME = "a0000000-0000-4000-8000-000000000002";
const view = (extra: Partial<ChannelView> = {}): ChannelView => ({
  id: "c0000000-0000-4000-8000-000000000001",
  name: "general",
  visibility: "public",
  kind: "channel",
  membership: "member",
  ...extra,
});
const person = (id: string, displayName: string) => ({
  id,
  displayName,
  avatarColor: 1,
  role: "member" as const,
});

describe("AC-98 · conversation intro", () => {
  it("AC-98 c1 · a channel: the very beginning of #name", () => {
    expect(introTitle(view(), ME)).toBe("This is the very beginning of #general");
    expect(introTitle(view({ visibility: "private", name: "finance" }), ME)).toBe(
      "This is the very beginning of #finance",
    );
  });

  it("AC-98 c2 · a direct message names the other people", () => {
    const dm = view({
      kind: "dm",
      visibility: "private",
      participants: [person(ME, "Priya"), person("b", "Vikram")],
    });
    expect(introTitle(dm, ME)).toBe("This is the very beginning of your conversation with Vikram");
    const group = view({
      kind: "group_dm",
      visibility: "private",
      participants: [person(ME, "Priya"), person("b", "Vikram"), person("c", "Meera")],
    });
    expect(introTitle(group, ME)).toBe(
      "This is the very beginning of your conversation with Vikram and Meera",
    );
    const self = view({ kind: "dm", visibility: "private", participants: [person(ME, "Priya")] });
    expect(introTitle(self, ME)).toBe(
      "This is the very beginning of your conversation with yourself",
    );
  });

  it("AC-98 c3 · names are joined as a sentence", () => {
    expect(listNames(["A"])).toBe("A");
    expect(listNames(["A", "B"])).toBe("A and B");
    expect(listNames(["A", "B", "C"])).toBe("A, B and C");
    expect(listNames([])).toBe("");
  });

  it("AC-98 c4 · created by a person on a date in the reader's zone", () => {
    expect(createdLine("Priya", "2026-11-28T20:00:00Z", "UTC")).toBe(
      "Created by Priya on 28 November 2026",
    );
    expect(createdLine("Priya", "2026-11-28T20:00:00Z", "Asia/Kolkata")).toBe(
      "Created by Priya on 29 November 2026",
    );
    expect(createdLine(null, "2026-11-28T20:00:00Z", "UTC")).toBe("Created on 28 November 2026");
  });

  it("AC-98 c5 · Add people and Edit topic only for people allowed to (PRD §2.2, AC-08, AC-64)", () => {
    const open = view();
    const closed = view({ visibility: "private" });
    expect(introActions(open, "member")).toEqual({ addPeople: false, editTopic: true });
    expect(introActions(closed, "member")).toEqual({ addPeople: true, editTopic: true });
    expect(introActions(open, "admin")).toEqual({ addPeople: true, editTopic: true });
    expect(introActions(closed, "guest")).toEqual({ addPeople: false, editTopic: false });
    // Previewing a public channel: no topic edits; an admin can still add people.
    const preview = view({ membership: "none" });
    expect(introActions(preview, "member")).toEqual({ addPeople: false, editTopic: false });
    expect(introActions(preview, "admin")).toEqual({ addPeople: true, editTopic: false });
    // Direct messages have no SCR-06.
    const dm = view({ kind: "dm", visibility: "private" });
    expect(introActions(dm, "admin")).toEqual({ addPeople: false, editTopic: false });
    // No member count: the viewer can't open SCR-06 at all.
    expect(introActions(view({ memberCount: undefined }), "admin").addPeople).toBe(true);
  });
});
