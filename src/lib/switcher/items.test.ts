import { describe, expect, it } from "vitest";
import { buildItems, LIMITS, rankName, type SwitcherSource } from "./items";

const source: SwitcherSource = {
  channels: [
    { id: "c1", name: "general", visibility: "public", joined: true },
    { id: "c2", name: "project-x", visibility: "private", joined: true },
    { id: "c3", name: "random", visibility: "public", joined: false },
    { id: "c4", name: "design-general", visibility: "public", joined: true },
  ],
  dms: [
    { id: "d1", kind: "dm", title: "Priya Sharma", otherIds: ["p1"] },
    { id: "d2", kind: "group_dm", title: "Priya Sharma, Vikram Rao", otherIds: ["p1", "p3"] },
  ],
  people: [
    { id: "p1", displayName: "Priya Sharma" },
    { id: "p2", displayName: "Meera Gupta" },
  ],
};

const labels = (items: { label: string }[]) => items.map((item) => item.label);

describe("rankName", () => {
  it("AC-50 c1 · starts with, then a word starts with, then contains", () => {
    expect(rankName("general", "gen")).toBe(0);
    expect(rankName("design-general", "gen")).toBe(1);
    expect(rankName("Priya Sharma", "sha")).toBe(1);
    expect(rankName("regenerate", "gen")).toBe(2);
    expect(rankName("random", "gen")).toBeNull();
    expect(rankName("General", "GEN")).toBe(0);
  });
});

describe("buildItems", () => {
  it("AC-50 c2 · nothing typed lists the person's channels and conversations only", () => {
    const items = buildItems(source, "");
    expect(labels(items)).toEqual([
      "general",
      "project-x",
      "design-general",
      "Priya Sharma",
      "Priya Sharma, Vikram Rao",
    ]);
    expect(items.some((item) => item.type === "person" || item.type === "search")).toBe(false);
  });

  it("AC-50 c3 · a person with a one-to-one is listed as that conversation, not twice, and Search ends the list", () => {
    const items = buildItems(source, "pri");
    expect(items.map((item) => item.type)).toEqual(["dm", "dm", "search"]);
    expect(items.at(-1)).toMatchObject({
      type: "search",
      query: "pri",
      label: "Search messages for “pri”",
    });
  });

  it("AC-50 c4 · channels the person could join are offered, marked not joined, once text is typed", () => {
    const items = buildItems(source, "rand");
    expect(items[0]).toMatchObject({ type: "channel", id: "c3", joined: false, label: "random" });
  });

  it("AC-50 c5 · a person without a conversation is offered as a person", () => {
    const items = buildItems(source, "meera");
    expect(items.map((item) => [item.type, item.label])).toEqual([
      ["person", "Meera Gupta"],
      ["search", "Search messages for “meera”"],
    ]);
  });

  it("AC-50 c6 · better matches come first within a group; ties keep the sidebar order", () => {
    const items = buildItems(source, "gen");
    expect(items.filter((item) => item.type === "channel").map((item) => item.label)).toEqual([
      "general",
      "design-general",
    ]);
  });

  it("AC-50 c7 · each group is capped, groups stay together in order, and Search is always last", () => {
    const many: SwitcherSource = {
      channels: Array.from({ length: 40 }, (_, i) => ({
        id: `c${i}`,
        name: `team-${i}`,
        visibility: "public" as const,
        joined: true,
      })),
      dms: [],
      people: [{ id: "p", displayName: "Team Lead" }],
    };
    const items = buildItems(many, "team");
    expect(items.filter((item) => item.type === "channel")).toHaveLength(LIMITS.channels);
    // A person is never crowded out by channels.
    expect(items.filter((item) => item.type === "person")).toHaveLength(1);
    expect(items.at(-1)?.type).toBe("search");
    const types = items.map((item) => item.type);
    expect(types).toEqual([...types].sort((a, b) => order(a) - order(b)));
    // With nothing typed the list is the person's own places, a little longer.
    expect(buildItems(many, "").filter((item) => item.type === "channel")).toHaveLength(
      LIMITS.channelsIdle,
    );
  });

  it("AC-50 c8 · nothing matches: only the Search option remains", () => {
    expect(labels(buildItems(source, "qqqq"))).toEqual(["Search messages for “qqqq”"]);
  });

  it("AC-50 c9 · the typed text is trimmed, and blank means nothing typed", () => {
    expect(buildItems(source, "   ")).toEqual(buildItems(source, ""));
    expect(buildItems(source, "  meera ").at(0)?.label).toBe("Meera Gupta");
  });
});

const order = (type: string) => ["channel", "dm", "person", "search"].indexOf(type);
