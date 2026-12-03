import type { RailMark } from "./rail-entries";

/**
 * AC-103 · the mark on the narrow menu button: a count of unseen mentions in conversations other
 * than the open one (a mention shows even when muted, AC-53), else a dot when any of them has
 * unread messages and isn't muted (AC-26), else nothing. The open conversation is left out: the
 * person is reading it.
 */
export function menuButtonMark(
  unread: Readonly<Record<string, number>>,
  mentions: Readonly<Record<string, number>>,
  muted: ReadonlySet<string> | { has: (id: string) => boolean },
  openId: string | null,
): RailMark {
  const count = Object.entries(mentions).reduce(
    (sum, [id, n]) => (id === openId || n <= 0 ? sum : sum + n),
    0,
  );
  if (count > 0) return { kind: "count", count };
  const unreadElsewhere = Object.entries(unread).some(
    ([id, n]) => id !== openId && n > 0 && !muted.has(id),
  );
  return unreadElsewhere ? { kind: "dot" } : null;
}
