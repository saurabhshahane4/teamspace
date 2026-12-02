import type { MessageCreated, ReadStateUpdated } from "@/lib/contracts/realtime";

// Unread counts on the client (AC-26, AC-27; ADR-0008). The sidebar loads counts from
// sidebar_state, then moves them from message.created (on channel:{id}) and read_state.updated
// (on user:{id}). Pure, so it's unit tested; the sidebar component holds the state.

/** The unread badge: the exact count, or "99+" above 99 (ADR-0008, handoff ChannelListItem). */
export function formatUnread(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/**
 * Where the "New messages" line goes: the index of the first message with `seq > lastReadSeq`,
 * where `lastReadSeq` is the value from the start of the visit (AC-27), or -1 when none is newer.
 */
export function firstUnreadIndex(messages: readonly { seq: number }[], lastReadSeq: number) {
  return messages.findIndex((message) => message.seq > lastReadSeq);
}

export interface ChannelUnread {
  count: number;
  /** The highest seq counted from a live event; null when the count came from sidebar_state. */
  newestSeq: number | null;
}

/** Per channel id, for the channels the sidebar lists. */
export type UnreadState = Readonly<Record<string, ChannelUnread>>;

/** A `message.created` carries no channel id (api.md §6); it's the topic's, added by the caller. */
export type UnreadEvent = (MessageCreated & { channelId: string }) | ReadStateUpdated;

export interface UnreadOptions {
  viewerId: string;
  /**
   * The channel being read right now: open, in a visible tab, with its newest message in view.
   * Its new messages are marked read instead of counted. null when there's none.
   */
  readingChannelId: string | null;
}

/**
 * The counts after an event. `reread` asks the caller to load sidebar_state again: a
 * read_state.updated that may leave some counted messages unread can't be applied on the client,
 * because counts from sidebar_state don't say which seqs they cover.
 */
export function applyUnreadEvent(
  counts: UnreadState,
  event: UnreadEvent,
  { viewerId, readingChannelId }: UnreadOptions,
): { counts: UnreadState; reread: boolean } {
  const current = counts[event.channelId];
  const unchanged = { counts, reread: false };
  if (!current) return unchanged;

  if (event.type === "message.created") {
    // Others' top-level messages only (ADR-0008): replies and one's own don't count.
    if (event.parentId !== null || event.authorId === viewerId) return unchanged;
    // AC-64: a system line (a topic change) is no unread message.
    if (event.kind === "system") return unchanged;
    if (event.channelId === readingChannelId) return unchanged;
    return {
      counts: {
        ...counts,
        [event.channelId]: {
          count: current.count + 1,
          newestSeq: Math.max(current.newestSeq ?? 0, event.seq),
        },
      },
      reread: false,
    };
  }

  // AC-88: "Mark unread" moved the position back; only sidebar_state knows the count from there.
  if (event.back) return { counts, reread: true };
  if (current.count === 0) return unchanged;
  if (current.newestSeq !== null && event.lastReadSeq >= current.newestSeq)
    return {
      counts: { ...counts, [event.channelId]: { count: 0, newestSeq: null } },
      reread: false,
    };
  return { counts, reread: true };
}
