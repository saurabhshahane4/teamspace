// AC-97 · the message list's jump controls as pure functions (docs/plans/slice-20.md): the
// "Jump to recent" / "↓ N new messages" button at the bottom and the "N new messages since 10:42"
// bar at the top. They sit with the "New messages" line (AC-27), which they jump to, and with
// Mark unread (AC-88), which moves that line and so brings the bar back.

interface CountedRow {
  id: string;
  seq: number;
  author: { id: string };
  kind: "user" | "system";
  parentId: string | null;
  status?: "sending" | "failed";
}

/** A message someone else posted, sent, top-level and not a system line. */
const othersMessage = (row: CountedRow, viewerId: string) =>
  row.status === undefined &&
  row.kind === "user" &&
  row.parentId === null &&
  row.author.id !== viewerId;

/** Shown when the reader is more than one screen above the newest message, or pages are pending. */
export function showJump({
  fromBottom,
  viewport,
  hasNewer,
}: {
  fromBottom: number;
  viewport: number;
  hasNewer: boolean;
}): boolean {
  return hasNewer || fromBottom > viewport;
}

/** Other people's messages after `sinceSeq` (the newest seq when the button appeared). */
export function arrivedSince(
  rows: readonly CountedRow[],
  sinceSeq: number | null,
  viewerId: string,
): number {
  if (sinceSeq === null) return 0;
  return rows.filter((row) => row.seq > sinceSeq && othersMessage(row, viewerId)).length;
}

export function jumpLabel(arrived: number): string {
  if (arrived === 0) return "Jump to recent";
  return `${arrived} new ${arrived === 1 ? "message" : "messages"}`;
}

export function showUnreadBar({
  hasFirstUnread,
  lineAbove,
  dismissed,
}: {
  hasFirstUnread: boolean;
  /** The "New messages" line is above the visible part of the list. */
  lineAbove: boolean;
  dismissed: boolean;
}): boolean {
  return hasFirstUnread && lineAbove && !dismissed;
}

/** Others' messages from the first unread on, with "+" while newer pages are still to load. */
export function unreadBarCount(
  rows: readonly CountedRow[],
  firstUnreadId: string,
  viewerId: string,
  hasNewer: boolean,
): string {
  const at = rows.findIndex((row) => row.id === firstUnreadId);
  const n = at === -1 ? 0 : rows.slice(at).filter((row) => othersMessage(row, viewerId)).length;
  return `${n}${hasNewer ? "+" : ""}`;
}

export function unreadBarText(count: string, since: string): string {
  return `${count} new ${count === "1" ? "message" : "messages"} since ${since}`;
}
