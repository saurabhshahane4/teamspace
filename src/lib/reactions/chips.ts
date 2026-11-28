// AC-46 · what a message's reactions look like: one chip per emoji, in the order each emoji first
// appeared, with its count, whether the viewer reacted and who (docs/plans/slice-8.md Q-S8-16).

/** One person's reaction, as read from `reaction` under RLS. */
export interface Reaction {
  emoji: string;
  userId: string;
  /** The reactor's display name; null when the viewer can't read their profile (AC-09). */
  name: string | null;
  createdAt: string;
}

export interface Chip {
  emoji: string;
  count: number;
  /** The viewer reacted with this emoji (the chip is highlighted). */
  mine: boolean;
  /** Names for the who-list, in reaction order; the viewer is "You". */
  names: string[];
}

/** How many names the who-list spells out before "and n more". */
export const WHO_LIMIT = 10;

export function chipsOf(reactions: readonly Reaction[], viewerId: string): Chip[] {
  const ordered = [...reactions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const byEmoji = new Map<string, Chip>();
  for (const reaction of ordered) {
    let chip = byEmoji.get(reaction.emoji);
    if (!chip) {
      chip = { emoji: reaction.emoji, count: 0, mine: false, names: [] };
      byEmoji.set(reaction.emoji, chip);
    }
    chip.count++;
    if (reaction.userId === viewerId) chip.mine = true;
    chip.names.push(reaction.userId === viewerId ? "You" : (reaction.name ?? "Someone"));
  }
  return [...byEmoji.values()];
}

/** "Priya, You" or, past the limit, "A, B, … and 3 more". */
export function whoReacted(names: readonly string[]): string {
  if (names.length <= WHO_LIMIT) return names.join(", ");
  return `${names.slice(0, WHO_LIMIT).join(", ")} and ${names.length - WHO_LIMIT} more`;
}
