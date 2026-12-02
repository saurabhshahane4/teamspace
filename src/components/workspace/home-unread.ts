// AC-82 · the rail's Home mark. A conversation counts when it has unread messages and isn't muted,
// or when it has an unseen mention of the person (a mention still shows in a muted channel, AC-53).

export function homeUnread(
  unread: Readonly<Record<string, number>>,
  mentions: Readonly<Record<string, number>>,
  muted: ReadonlySet<string> | { has: (id: string) => boolean },
): boolean {
  return (
    Object.entries(unread).some(([id, count]) => count > 0 && !muted.has(id)) ||
    Object.values(mentions).some((count) => count > 0)
  );
}
