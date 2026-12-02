// AC-98 · the intro at the very start of a conversation's history: what it is, who started it and
// when, and the two first steps for people allowed to take them. Words only; the UI renders text.

import type { ChannelView, WorkspaceRole } from "@/lib/contracts/channels";
import { readerZone } from "@/lib/messages/layout";

type Role = (typeof WorkspaceRole.options)[number];

/** "A", "A and B", "A, B and C". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function introTitle(view: ChannelView, viewerId: string): string {
  if (view.kind === "channel") return `This is the very beginning of #${view.name}`;
  const others = (view.participants ?? []).filter((person) => person.id !== viewerId);
  const names = others.length > 0 ? listNames(others.map((p) => p.displayName)) : "yourself";
  return `This is the very beginning of your conversation with ${names}`;
}

/** "Created by Priya on 28 November 2026" (the reader's zone); without a readable creator, no name. */
export function createdLine(creator: string | null, createdAt: string, zone: string): string {
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone: readerZone(zone),
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(createdAt));
  return creator ? `Created by ${creator} on ${date}` : `Created on ${date}`;
}

/**
 * The same rules as SCR-06 (members-dialog.tsx, PRD §2.2): admins add people anywhere, members add
 * people to private channels they're in; channel members other than guests edit the topic (AC-11,
 * AC-64). Direct messages have neither.
 */
export function introActions(
  view: ChannelView,
  role: Role,
): { addPeople: boolean; editTopic: boolean } {
  if (view.kind !== "channel") return { addPeople: false, editTopic: false };
  const isMember = view.membership === "member";
  return {
    addPeople: role === "admin" || (role === "member" && isMember && view.visibility === "private"),
    editTopic: isMember && role !== "guest",
  };
}
