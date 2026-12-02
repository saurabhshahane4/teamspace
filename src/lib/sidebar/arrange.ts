import type { ChannelKind, ChannelVisibility } from "@/lib/contracts/channels";
import type { BuiltInSection, SidebarSection } from "@/lib/contracts/sidebar";

// Slice 17 · how the sidebar arranges the person's conversations into sections (SCR-02; AC-83 to
// AC-85; docs/plans/slice-17.md Q-S17-3 to Q-S17-6). Pure, so it is unit tested.
//
// - Starred comes first, then the person's own sections in the order they made them, then Channels
//   and Direct messages.
// - A conversation is in exactly one section: Starred when starred; otherwise the personal section
//   it was moved to; otherwise Channels or Direct messages.
// - Only conversations the person is in are arranged: the lists come from `sidebar_state` and
//   `dm_state`, and stars and placements are read under RLS, so one they can no longer read is in
//   none of them (AC-84).
// - A collapsed section still shows the open conversation and any with unread mentions (AC-83).

/** One row of the sidebar: a channel or a direct message the person is in. */
export interface SidebarItem {
  id: string;
  kind: ChannelKind;
  name: string;
  visibility: ChannelVisibility;
  unreadCount: number;
  mentionCount: number;
}

/** The person's own sidebar data in one workspace, read under RLS. */
export interface PersonalSidebar {
  /** Starred conversation ids (any workspace; only the ones in the lists count). */
  stars: string[];
  /** Personal sections of this workspace, oldest first. */
  sections: SidebarSection[];
  /** Conversation id → personal section id. */
  placements: Record<string, string>;
  /** Collapsed built-in sections. */
  collapsed: BuiltInSection[];
}

export const EMPTY_PERSONAL: PersonalSidebar = {
  stars: [],
  sections: [],
  placements: {},
  collapsed: [],
};

export type GroupKind = "starred" | "section" | "channels" | "dms";

export interface SidebarGroup {
  /** `starred`, `channels`, `dms`, or the personal section's id: what the collapse API takes. */
  key: string;
  kind: GroupKind;
  title: string;
  collapsed: boolean;
  /** Every conversation in the section. */
  items: SidebarItem[];
  /** What is on screen: all of `items`, or when collapsed the open one and those with mentions. */
  shown: SidebarItem[];
}

export interface ArrangeOptions {
  /** The open conversation, which stays visible in a collapsed section. */
  activeId: string | null;
  /** The live unseen-mention count of a conversation, when known; else the item's own. */
  mentionsOf?: (id: string) => number | undefined;
}

/** Where a conversation sits: `starred`, a personal section id, or its built-in section. */
export function sectionOf(item: SidebarItem, personal: PersonalSidebar): string {
  if (personal.stars.includes(item.id)) return "starred";
  const placed = personal.placements[item.id];
  if (placed && personal.sections.some((section) => section.id === placed)) return placed;
  return item.kind === "channel" ? "channels" : "dms";
}

/**
 * The sidebar's sections, in order, with the rows each shows. Starred is left out while nothing is
 * starred; personal sections, Channels and Direct messages are always there. Channels keep the
 * order they were given (by name), conversations theirs (newest activity first); a mixed section
 * lists its channels before its conversations.
 */
export function arrangeSidebar(
  channels: readonly SidebarItem[],
  dms: readonly SidebarItem[],
  personal: PersonalSidebar,
  { activeId, mentionsOf }: ArrangeOptions,
): SidebarGroup[] {
  const buckets = new Map<string, SidebarItem[]>();
  for (const item of [...channels, ...dms]) {
    const key = sectionOf(item, personal);
    buckets.set(key, [...(buckets.get(key) ?? []), item]);
  }
  const collapsedBuiltIn = new Set<string>(personal.collapsed);
  const mentions = (item: SidebarItem) => mentionsOf?.(item.id) ?? item.mentionCount;
  const group = (key: string, kind: GroupKind, title: string, collapsed: boolean): SidebarGroup => {
    const items = buckets.get(key) ?? [];
    const shown = collapsed
      ? items.filter((item) => item.id === activeId || mentions(item) > 0)
      : items;
    return { key, kind, title, collapsed, items, shown };
  };

  const groups: SidebarGroup[] = [];
  if (buckets.has("starred"))
    groups.push(group("starred", "starred", "Starred", collapsedBuiltIn.has("starred")));
  for (const section of personal.sections)
    groups.push(group(section.id, "section", section.name, section.collapsed));
  groups.push(group("channels", "channels", "Channels", collapsedBuiltIn.has("channels")));
  groups.push(group("dms", "dms", "Direct messages", collapsedBuiltIn.has("dms")));
  return groups;
}
