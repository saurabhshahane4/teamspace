// AC-86, AC-89 · pure rules for the Unreads entry and view, unit tested.

/**
 * How many conversations the Unreads entry marks, from the sidebar's live counts (AC-26, AC-23,
 * AC-53): those with unread messages, except muted ones without an unseen mention. The same rule as
 * `unread_conversations`, applied on the client where the channel page already holds the counts.
 */
export function liveUnreadConversations(
  unread: Readonly<Record<string, { count: number }>>,
  mentions: Readonly<Record<string, number>>,
  isMuted: (channelId: string) => boolean,
): number {
  let total = 0;
  for (const [id, { count }] of Object.entries(unread)) {
    if (count <= 0) continue;
    if (isMuted(id) && (mentions[id] ?? 0) === 0) continue;
    total += 1;
  }
  return total;
}

/** The items "Mark all as read" sends: each conversation shown, up to the newest seq shown. */
export function markAllItems(
  conversations: readonly { id: string; newestSeq: number }[],
): { channelId: string; seq: number }[] {
  return conversations.map((c) => ({ channelId: c.id, seq: c.newestSeq }));
}

/** "Show 12 earlier unread messages in #general" (AC-86: the rest open in the conversation). */
export function moreLine(more: number, label: string): string {
  return `${more} earlier unread ${more === 1 ? "message" : "messages"} in ${label}`;
}
