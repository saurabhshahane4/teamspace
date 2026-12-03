import { describe, expect, it } from "vitest";
import { BIG_EMOJI_MAX, isBigEmoji } from "./big-emoji";

// AC-96 · a message of only 1 to 3 standard emoji (spaces allowed, nothing else) shows them larger.

describe("AC-96 · isBigEmoji", () => {
  it("AC-96 c1 · one, two or three standard emoji, with or without spaces", () => {
    expect(isBigEmoji("🎉")).toBe(true);
    expect(isBigEmoji("🎉🎉")).toBe(true);
    expect(isBigEmoji("🎉 👍 🚀")).toBe(true);
    expect(isBigEmoji("  😀\n")).toBe(true);
    expect(BIG_EMOJI_MAX).toBe(3);
  });

  it("AC-96 c2 · four or more emoji, or none, stay normal size", () => {
    expect(isBigEmoji("🎉🎉🎉🎉")).toBe(false);
    expect(isBigEmoji("")).toBe(false);
    expect(isBigEmoji("   ")).toBe(false);
  });

  it("AC-96 c3 · a ZWJ sequence counts as one emoji", () => {
    expect(isBigEmoji("👩‍💻")).toBe(true);
    expect(isBigEmoji("👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦")).toBe(true);
    expect(isBigEmoji("🏳️‍🌈")).toBe(true);
    expect(isBigEmoji("👩‍💻👩‍💻👩‍💻👩‍💻")).toBe(false);
  });

  it("AC-96 c4 · skin tones stay part of their emoji", () => {
    expect(isBigEmoji("👍🏽")).toBe(true);
    expect(isBigEmoji("👋🏿 👋🏻 🤝🏼")).toBe(true);
  });

  it("AC-96 c5 · flags are one emoji each", () => {
    expect(isBigEmoji("🇮🇳")).toBe(true);
    expect(isBigEmoji("🇮🇳🇬🇧🇺🇸")).toBe(true);
    expect(isBigEmoji("🏴󠁧󠁢󠁳󠁣󠁴󠁿")).toBe(true); // Scotland, a tag sequence
  });

  it("AC-96 c6 · keycaps are emoji, bare digits and symbols are not", () => {
    expect(isBigEmoji("1️⃣")).toBe(true);
    expect(isBigEmoji("#️⃣ 2️⃣")).toBe(true);
    expect(isBigEmoji("1")).toBe(false);
    expect(isBigEmoji("#")).toBe(false);
    expect(isBigEmoji("*")).toBe(false);
    // Text-presentation symbols without the emoji selector aren't standard emoji.
    expect(isBigEmoji("©")).toBe(false);
    expect(isBigEmoji("❤️")).toBe(true);
  });

  it("AC-96 c7 · text mixed with emoji, markup or a mention stays normal size", () => {
    expect(isBigEmoji("ok 👍")).toBe(false);
    expect(isBigEmoji("👍!")).toBe(false);
    expect(isBigEmoji("*🎉*")).toBe(false);
    expect(isBigEmoji(":tada:")).toBe(false);
    expect(isBigEmoji("<@a0000000-0000-4000-8000-000000000002> 🎉")).toBe(false);
    expect(isBigEmoji("🎉 a")).toBe(false);
    expect(isBigEmoji("‍")).toBe(false);
  });
});
