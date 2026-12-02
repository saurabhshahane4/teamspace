// AC-51, AC-52 · where an activity item or a notification opens, and how a row reads.

/** The message a link opens: a top-level one, or a reply (whose parent is its thread). */
export interface LinkedMessage {
  channelId: string;
  id: string;
  parentId: string | null;
}

/**
 * Slice 10's jump (AC-49): the channel or conversation at the message; a reply opens its thread with
 * the reply marked (`?at=<parent>&thread=<parent>&reply=<id>`).
 */
export function activityHref(workspaceId: string, message: LinkedMessage): string {
  const base = `/w/${workspaceId}/c/${message.channelId}`;
  return message.parentId
    ? `${base}?at=${message.parentId}&thread=${message.parentId}&reply=${message.id}`
    : `${base}?at=${message.id}`;
}

export type ActivityKind = "mention" | "dm" | "reply" | "reminder";

/** "Priya mentioned you in #general": who, what and where, for the row and its screen-reader text. */
export function activityLine({
  kind,
  author,
  where,
  conversation,
  group = false,
}: {
  kind: ActivityKind;
  /** null when the reader can't see the author's profile. */
  author: string | null;
  /** "#general", or the other people's names for a conversation. */
  where: string;
  conversation: boolean;
  group?: boolean;
}): string {
  const who = author ?? "Someone";
  switch (kind) {
    case "mention":
      return `${who} mentioned you in ${where}`;
    case "dm":
      return group ? `${who} wrote in ${where}` : `${who} sent you a direct message`;
    case "reply":
      return conversation ? `${who} replied in a conversation` : `${who} replied in ${where}`;
    case "reminder":
      // Slice 19 (AC-94): the person asked to be reminded about this message.
      return conversation
        ? `Reminder: a message from ${who} in a conversation`
        : `Reminder: a message from ${who} in ${where}`;
  }
}

/** The sidebar badge: the number, "99+" above 99. */
export function formatCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}
