import { describe, expect, it } from "vitest";
import {
  Emoji,
  MAX_REACTION_KINDS,
  parseReactionChanged,
  REACTION_PALETTE,
  isOneEmoji,
} from "./reactions";

// AC-46 · reaction contracts (docs/api.md §3.5, §6; docs/plans/slice-8.md Q-S8-3, Q-S8-5).

const realtimeId = "fb15002d-7697-4ccd-8c4c-4bbd345e4f96";
const messageId = "c0000000-0000-4000-8000-000000000009";

describe("AC-46 · Emoji", () => {
  it("AC-46 · accepts one emoji: plain, with a variation selector, a skin tone, a flag, a keycap, a ZWJ sequence", () => {
    for (const emoji of ["👍", "❤️", "👍🏽", "🇮🇳", "1️⃣", "#️⃣", "👩‍💻", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "✅", "🙏"])
      expect(isOneEmoji(emoji), emoji).toBe(true);
    expect(Emoji.safeParse("🎉").success).toBe(true);
  });

  it("AC-46 · refuses letters, digits, markup, several emoji, spaces and an empty string", () => {
    for (const bad of [
      "",
      "a",
      "ab",
      "1",
      "<b>",
      "👍👍",
      "👍 ",
      " 👍",
      "👍a",
      "x".repeat(40),
      "́",
      "🇮",
    ])
      expect(isOneEmoji(bad), JSON.stringify(bad)).toBe(false);
    expect(Emoji.safeParse("a").success).toBe(false);
  });

  it("AC-46 · the picker's emoji are all valid and distinct, and the cap is 20", () => {
    expect(REACTION_PALETTE).toHaveLength(12);
    expect(new Set(REACTION_PALETTE).size).toBe(12);
    for (const emoji of REACTION_PALETTE) expect(isOneEmoji(emoji), emoji).toBe(true);
    expect(MAX_REACTION_KINDS).toBe(20);
  });
});

describe("AC-46 · reaction.changed", () => {
  it("AC-46 · parses with the id Realtime adds to database broadcasts", () => {
    expect(
      parseReactionChanged({ v: 1, id: realtimeId, type: "reaction.changed", messageId }),
    ).toEqual({ v: 1, type: "reaction.changed", messageId });
  });

  it("AC-46 · passes on ids only, whatever else the payload carries (security rule 3)", () => {
    const parsed = parseReactionChanged({
      v: 1,
      type: "reaction.changed",
      messageId,
      emoji: "👍",
      userId: realtimeId,
      body: "secret",
    });
    expect(parsed).toEqual({ v: 1, type: "reaction.changed", messageId });
  });

  it("AC-46 · a payload off the contract is dropped", () => {
    expect(parseReactionChanged(null)).toBeNull();
    expect(parseReactionChanged("reaction.changed")).toBeNull();
    expect(parseReactionChanged({ v: 2, type: "reaction.changed", messageId })).toBeNull();
    expect(parseReactionChanged({ v: 1, type: "message.created", messageId })).toBeNull();
    expect(parseReactionChanged({ v: 1, type: "reaction.changed", messageId: "1" })).toBeNull();
  });
});
