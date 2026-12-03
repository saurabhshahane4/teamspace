import { plainText } from "@/lib/activity/plain";

// AC-110, AC-113 (ADR-0029, TL-10) · the DMs tab: its count in the tab bar, each row's preview
// line and time, and the "Find a DM" filter. Text stays text: the callers render React text nodes
// (security rule 7).

/**
 * The DMs tab's count: unread messages in direct messages that aren't muted, plus unseen mentions
 * in muted ones (a mention shows even when muted, AC-53). A mention in a thread reply has no
 * unread top-level message behind it, so a conversation counts at least its mentions.
 */
export function dmTabCount(
  unread: Readonly<Record<string, number>>,
  mentions: Readonly<Record<string, number>>,
  muted: ReadonlySet<string> | { has: (id: string) => boolean },
  dmIds: readonly string[],
): number {
  return dmIds.reduce((sum, id) => {
    const mentioned = Math.max(0, mentions[id] ?? 0);
    if (muted.has(id)) return sum + mentioned;
    return sum + Math.max(Math.max(0, unread[id] ?? 0), mentioned);
  }, 0);
}

export interface PreviewMessage {
  body: string;
  authorId: string;
  viewerId: string;
  /** A group conversation: the author's name comes first. */
  group: boolean;
  /** Display names by user id, for the author and `<@id>` mentions. */
  names: ReadonlyMap<string, string>;
}

/**
 * One line for a conversation's last message: "You: " before the person's own, the author's name
 * in a group, mentions as @Name, whitespace collapsed; "Attachment" when there is no text (a
 * message with files only). null when the conversation has no message yet.
 */
export function previewLine(message: PreviewMessage | null): string | null {
  if (!message) return null;
  const text = plainText(message.body, message.names, 120) || "Attachment";
  if (message.authorId === message.viewerId) return `You: ${text}`;
  if (message.group) return `${message.names.get(message.authorId) ?? "Someone"}: ${text}`;
  return text;
}

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const DAY = 86_400_000;

/** The last message's time: the time today, "Yesterday", the weekday within a week, else the date. */
export function shortWhen(at: Date, now: Date, locale?: string): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  // Some ICU versions put a narrow no-break space before AM/PM; the label is the same either way.
  if (days <= 0)
    return at
      .toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
      .replace(/ /gu, " ");
  if (days === 1) return "Yesterday";
  if (days < 7) return at.toLocaleDateString(locale, { weekday: "short" });
  return at.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** "Find a DM": the conversation's names contain the query, ignoring case and accents. */
export function matchesFilter(title: string, query: string): boolean {
  const wanted = fold(query.trim());
  return wanted === "" || fold(title).includes(wanted);
}
