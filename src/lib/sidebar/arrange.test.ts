import { describe, expect, it } from "vitest";
import { arrangeSidebar, EMPTY_PERSONAL, sectionOf, type SidebarItem } from "./arrange";

// docs/plans/slice-17.md §3.4 · how the sidebar arranges conversations into sections (SCR-02).

const channel = (id: string, mentionCount = 0): SidebarItem => ({
  id,
  kind: "channel",
  name: id,
  visibility: "public",
  unreadCount: 0,
  mentionCount,
});
const dm = (id: string, mentionCount = 0): SidebarItem => ({
  id,
  kind: "dm",
  name: id,
  visibility: "private",
  unreadCount: 0,
  mentionCount,
});

const channels = [channel("design"), channel("general"), channel("random")];
const dms = [dm("priya"), dm("vikram")];
const projects = { id: "s-projects", name: "Projects", collapsed: false };
const clients = { id: "s-clients", name: "Clients", collapsed: false };

const titles = (groups: ReturnType<typeof arrangeSidebar>) => groups.map((g) => g.title);
const ids = (groups: ReturnType<typeof arrangeSidebar>, title: string) =>
  groups.find((g) => g.title === title)?.shown.map((item) => item.id);

describe("arrangeSidebar", () => {
  it("AC-83 c5 · with nothing arranged: Channels then Direct messages, no Starred", () => {
    const groups = arrangeSidebar(channels, dms, EMPTY_PERSONAL, { activeId: null });
    expect(titles(groups)).toEqual(["Channels", "Direct messages"]);
    expect(ids(groups, "Channels")).toEqual(["design", "general", "random"]);
    expect(ids(groups, "Direct messages")).toEqual(["priya", "vikram"]);
  });

  it("AC-84 c5 · starred conversations move to Starred at the top, channels before DMs", () => {
    const groups = arrangeSidebar(
      channels,
      dms,
      { ...EMPTY_PERSONAL, stars: ["vikram", "random"] },
      {
        activeId: null,
      },
    );
    expect(titles(groups)[0]).toBe("Starred");
    expect(ids(groups, "Starred")).toEqual(["random", "vikram"]);
    expect(ids(groups, "Channels")).toEqual(["design", "general"]);
    expect(ids(groups, "Direct messages")).toEqual(["priya"]);
  });

  it("AC-84 c5 · a star of a conversation not in the lists (no longer readable) shows nowhere", () => {
    const groups = arrangeSidebar(
      channels,
      dms,
      { ...EMPTY_PERSONAL, stars: ["finance"] },
      {
        activeId: null,
      },
    );
    expect(titles(groups)).toEqual(["Channels", "Direct messages"]);
    expect(groups.flatMap((g) => g.items).map((i) => i.id)).not.toContain("finance");
  });

  it("AC-85 c8 · personal sections sit between Starred and Channels, in the order they were made, even empty", () => {
    const groups = arrangeSidebar(
      channels,
      dms,
      {
        ...EMPTY_PERSONAL,
        stars: ["general"],
        sections: [projects, clients],
        placements: { design: "s-projects", priya: "s-projects" },
      },
      { activeId: null },
    );
    expect(titles(groups)).toEqual([
      "Starred",
      "Projects",
      "Clients",
      "Channels",
      "Direct messages",
    ]);
    expect(ids(groups, "Projects")).toEqual(["design", "priya"]);
    expect(ids(groups, "Clients")).toEqual([]);
    expect(ids(groups, "Channels")).toEqual(["random"]);
    expect(ids(groups, "Direct messages")).toEqual(["vikram"]);
  });

  it("AC-85 c8 · a conversation is in exactly one section: a star wins over a placement", () => {
    const personal = {
      ...EMPTY_PERSONAL,
      stars: ["design"],
      sections: [projects],
      placements: { design: "s-projects" },
    };
    const groups = arrangeSidebar(channels, dms, personal, { activeId: null });
    expect(ids(groups, "Starred")).toEqual(["design"]);
    expect(ids(groups, "Projects")).toEqual([]);
    const all = groups.flatMap((g) => g.items.map((i) => i.id));
    expect(all).toHaveLength(new Set(all).size);
    expect(sectionOf(channel("design"), { ...personal, stars: [] })).toBe("s-projects");
  });

  it("AC-85 c8 · a placement in a deleted section counts as none", () => {
    const groups = arrangeSidebar(
      channels,
      dms,
      { ...EMPTY_PERSONAL, placements: { design: "gone" } },
      {
        activeId: null,
      },
    );
    expect(ids(groups, "Channels")).toEqual(["design", "general", "random"]);
  });

  it("AC-83 c5 · a collapsed section shows only the open conversation and those with unread mentions", () => {
    const groups = arrangeSidebar(
      [channel("design"), channel("general", 2), channel("random")],
      [dm("priya"), dm("vikram", 1)],
      { ...EMPTY_PERSONAL, collapsed: ["channels", "dms"] },
      { activeId: "random" },
    );
    const channelsGroup = groups.find((g) => g.key === "channels")!;
    expect(channelsGroup.collapsed).toBe(true);
    expect(channelsGroup.items).toHaveLength(3);
    expect(channelsGroup.shown.map((i) => i.id)).toEqual(["general", "random"]);
    expect(ids(groups, "Direct messages")).toEqual(["vikram"]);
  });

  it("AC-83 c5 · the live mention count wins over the server's", () => {
    const groups = arrangeSidebar(
      [channel("design", 3), channel("general")],
      [],
      { ...EMPTY_PERSONAL, collapsed: ["channels"] },
      {
        activeId: null,
        mentionsOf: (id) => (id === "general" ? 1 : id === "design" ? 0 : undefined),
      },
    );
    expect(ids(groups, "Channels")).toEqual(["general"]);
  });

  it("AC-83 c5 · Starred and personal sections collapse the same way", () => {
    const groups = arrangeSidebar(
      channels,
      dms,
      {
        stars: ["general", "random"],
        sections: [{ ...projects, collapsed: true }],
        placements: { design: "s-projects" },
        collapsed: ["starred"],
      },
      { activeId: "design" },
    );
    expect(groups.find((g) => g.key === "starred")?.shown).toEqual([]);
    expect(ids(groups, "Projects")).toEqual(["design"]);
    expect(groups.find((g) => g.key === "s-projects")?.collapsed).toBe(true);
  });
});
