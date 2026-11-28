import { z } from "zod";

// Reaction contracts (docs/api.md §3.5, §6; docs/plans/slice-8.md Q-S8-3, Q-S8-5).

/** The emoji the picker offers (Q-S8-3); the server accepts any single emoji. */
export const REACTION_PALETTE = [
  "👍",
  "❤️",
  "😂",
  "🎉",
  "😮",
  "😢",
  "🙏",
  "👀",
  "✅",
  "🔥",
  "🚀",
  "💯",
] as const;

/** At most this many distinct emoji on one message (`add_reaction`, 409 `limit_reached`). */
export const MAX_REACTION_KINDS = 20;

const PICTOGRAPH = String.raw`\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?[\u{E0020}-\u{E007F}]*`;
const ONE_EMOJI = new RegExp(
  String.raw`^(?:${PICTOGRAPH}(?:‍${PICTOGRAPH})*|\p{Regional_Indicator}{2}|[0-9#*]️?⃣)$`,
  "u",
);
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * Exactly one emoji: a single grapheme that is a pictograph (with a variation selector, skin tone,
 * tag characters or ZWJ joins), a flag, or a keycap; at most 32 UTF-16 units. Letters, digits,
 * markup and spaces are refused, so a reaction can never carry free text.
 */
export function isOneEmoji(value: string): boolean {
  if (value.length === 0 || value.length > 32) return false;
  let graphemes = 0;
  for (const _ of segmenter.segment(value)) if (++graphemes > 1) return false;
  return ONE_EMOJI.test(value);
}

export const Emoji = z.string().refine(isOneEmoji, "Use a single emoji.");

/** Sent to channel:{id} when a reaction on one of its messages is added or removed (AC-46). */
export const ReactionChanged = z.strictObject({
  type: z.literal("reaction.changed"),
  messageId: z.uuid(),
  v: z.literal(1),
});
export type ReactionChanged = z.infer<typeof ReactionChanged>;

/** A `reaction.changed` broadcast, or null. Contract keys only, as `parseMentionCreated`. */
export function parseReactionChanged(payload: unknown): ReactionChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, messageId, v } = payload as Record<string, unknown>;
  const parsed = ReactionChanged.safeParse({ type, messageId, v });
  return parsed.success ? parsed.data : null;
}
