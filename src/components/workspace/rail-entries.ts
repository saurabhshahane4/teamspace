import { Bell, Bookmark, Home, Inbox, MessagesSquare, type LucideIcon } from "lucide-react";

// AC-82 · the app rail's buttons as a list (docs/plans/slice-16.md §3.3, extension point E-2). The
// rail (and its narrow strip) draws one link per entry, in order; nothing else knows the entries.
// Slice 18 added "Unreads" and "Threads" (AC-89) with one entry each here, plus one field on
// RailMarks for each unread mark.

/** What the rail's unread marks are made from (live in RailMarksProvider). */
export interface RailMarks {
  /** Some conversation has unread messages that aren't muted, or an unseen mention (AC-26, AC-53). */
  homeUnread: boolean;
  /** Unread Activity items (AC-51). */
  activityCount: number;
  /** Slice 18 (AC-89): conversations listed in Unreads (AC-86). */
  unreadsCount: number;
  /** Slice 18 (AC-89): followed threads with unread replies (AC-87). */
  threadsCount: number;
}

export type RailMark = { kind: "dot" } | { kind: "count"; count: number } | null;

export interface RailEntry {
  id: string;
  label: string;
  icon: LucideIcon;
  /**
   * Where the entry links. `home` is the last conversation opened, else #general (useReturnTo,
   * AC-28): Home never links to /w/:id, whose redirect blanks the page until the channel arrives.
   */
  href: (workspaceId: string, home: string) => string;
  /** Whether the current page belongs to this entry (`aria-current="page"`). */
  isActive: (pathname: string, workspaceId: string) => boolean;
  mark: (marks: RailMarks) => RailMark;
}

export const RAIL_ENTRIES: readonly RailEntry[] = [
  {
    id: "home",
    label: "Home",
    icon: Home,
    href: (_ws, home) => home,
    // Home is the conversations: the workspace page and every channel or direct message, and the
    // phone's Home and DMs tab pages when they show at tablet width (Slice 22, AC-111).
    isActive: (path, ws) =>
      path === `/w/${ws}` ||
      path.startsWith(`/w/${ws}/c/`) ||
      path === `/w/${ws}/home` ||
      path === `/w/${ws}/dms`,
    mark: (marks) => (marks.homeUnread ? { kind: "dot" } : null),
  },
  {
    id: "activity",
    label: "Activity",
    icon: Bell,
    href: (ws) => `/w/${ws}/activity`,
    isActive: (path, ws) => path.startsWith(`/w/${ws}/activity`),
    mark: (marks) =>
      marks.activityCount > 0 ? { kind: "count", count: marks.activityCount } : null,
  },
  // Slice 18 (AC-89): Unreads (SCR-19) and Threads (SCR-20), with the sidebar entries' marks.
  {
    id: "unreads",
    label: "Unreads",
    icon: Inbox,
    href: (ws) => `/w/${ws}/unreads`,
    isActive: (path, ws) => path.startsWith(`/w/${ws}/unreads`),
    mark: (marks) => (marks.unreadsCount > 0 ? { kind: "count", count: marks.unreadsCount } : null),
  },
  {
    id: "threads",
    label: "Threads",
    icon: MessagesSquare,
    href: (ws) => `/w/${ws}/threads`,
    isActive: (path, ws) => path.startsWith(`/w/${ws}/threads`),
    mark: (marks) => (marks.threadsCount > 0 ? { kind: "count", count: marks.threadsCount } : null),
  },
  {
    id: "saved",
    label: "Saved",
    icon: Bookmark,
    href: (ws) => `/w/${ws}/saved`,
    isActive: (path, ws) => path.startsWith(`/w/${ws}/saved`),
    // Saved items are never unread, so Saved has no mark (Q-S16-6).
    mark: () => null,
  },
];

/** The workspace's initial for the rail's tile: the first letter or digit of its name. */
export function workspaceInitial(name: string): string {
  const letter = [...name.trim()].find((char) => /[\p{L}\p{N}]/u.test(char));
  return (letter ?? "?").toLocaleUpperCase();
}
