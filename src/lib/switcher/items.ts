// What the quick switcher lists (AC-50, docs/screens.md SCR-04 "Quick switcher", Q-S10-15).
// Pure: the component fetches the three sources, this ranks and caps them.

export interface SwitcherChannel {
  id: string;
  name: string;
  visibility: "public" | "private";
  /** The person is a member: public channels they could join are `false`. */
  joined: boolean;
}

export interface SwitcherDm {
  id: string;
  kind: "dm" | "group_dm";
  /** The other people's names. */
  title: string;
  otherIds: string[];
}

export interface SwitcherPerson {
  id: string;
  displayName: string;
}

export interface SwitcherSource {
  /** In sidebar order: the person's own channels first. */
  channels: SwitcherChannel[];
  /** Newest activity first. */
  dms: SwitcherDm[];
  /** People the person may message (`find_people`, AC-44); only fetched once something is typed. */
  people: SwitcherPerson[];
}

export type SwitcherItem =
  | {
      type: "channel";
      key: string;
      id: string;
      label: string;
      visibility: "public" | "private";
      joined: boolean;
    }
  | { type: "dm"; key: string; id: string; label: string; kind: "dm" | "group_dm" }
  | { type: "person"; key: string; id: string; label: string }
  | { type: "search"; key: string; label: string; query: string };

/** At most this many of each group: typing, and opening with nothing typed. */
export const LIMITS = { channels: 6, dms: 3, people: 3, channelsIdle: 8, dmsIdle: 4 } as const;

/** 0: the name starts with the text; 1: a word of it does; 2: it contains it; null: no match. */
export function rankName(name: string, text: string): 0 | 1 | 2 | null {
  const lower = name.toLowerCase();
  const needle = text.toLowerCase();
  if (lower.startsWith(needle)) return 0;
  if (lower.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(needle))) return 1;
  return lower.includes(needle) ? 2 : null;
}

/** Best matches first; the sidebar's order breaks ties. */
function ranked<T>(items: readonly T[], nameOf: (item: T) => string, text: string, limit: number) {
  return items
    .map((item, index) => ({ item, index, rank: rankName(nameOf(item), text) }))
    .filter((entry): entry is { item: T; index: number; rank: 0 | 1 | 2 } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function buildItems(source: SwitcherSource, typed: string): SwitcherItem[] {
  const text = typed.trim();
  const items: SwitcherItem[] = [];

  if (text === "") {
    // Opened empty: the person's own places, in the order of the sidebar.
    for (const channel of source.channels.filter((c) => c.joined).slice(0, LIMITS.channelsIdle))
      items.push(channelItem(channel));
    for (const dm of source.dms.slice(0, LIMITS.dmsIdle)) items.push(dmItem(dm));
    return items;
  }

  for (const channel of ranked(source.channels, (c) => c.name, text, LIMITS.channels))
    items.push(channelItem(channel));
  const dms = ranked(source.dms, (d) => d.title, text, LIMITS.dms);
  for (const dm of dms) items.push(dmItem(dm));
  // Someone who already has a one-to-one is listed as that conversation, not a second time.
  const talkingTo = new Set(source.dms.filter((d) => d.kind === "dm").flatMap((d) => d.otherIds));
  const people = source.people.filter((person) => !talkingTo.has(person.id));
  for (const person of ranked(people, (p) => p.displayName, text, LIMITS.people))
    items.push({
      type: "person",
      key: `person:${person.id}`,
      id: person.id,
      label: person.displayName,
    });
  items.push({
    type: "search",
    key: "search",
    label: `Search messages for “${text}”`,
    query: text,
  });
  return items;
}

const channelItem = (channel: SwitcherChannel): SwitcherItem => ({
  type: "channel",
  key: `channel:${channel.id}`,
  id: channel.id,
  label: channel.name,
  visibility: channel.visibility,
  joined: channel.joined,
});

const dmItem = (dm: SwitcherDm): SwitcherItem => ({
  type: "dm",
  key: `dm:${dm.id}`,
  id: dm.id,
  label: dm.title,
  kind: dm.kind,
});
