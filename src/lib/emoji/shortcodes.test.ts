import { describe, expect, it } from "vitest";
import {
  emojiQuery,
  insertEmoji,
  loadEmoji,
  matchEmoji,
  standardOnly,
  type EmojiEntry,
} from "./shortcodes";

// AC-92 · `:shortcode:` suggestions.

const LIST: EmojiEntry[] = [
  { emoji: "🎉", names: ["tada"], description: "party popper", category: "Activities" },
  { emoji: "😀", names: ["grinning"], description: "grinning face", category: "Smileys & Emotion" },
  { emoji: "👍", names: ["+1", "thumbsup"], description: "thumbs up", category: "People & Body" },
  { emoji: "🌮", names: ["taco"], description: "taco", category: "Food & Drink" },
  { emoji: "🍵", names: ["tea"], description: "teacup without handle", category: "Food & Drink" },
];

describe("AC-92 · emojiQuery", () => {
  it("AC-92 c1 · a colon and at least two letters before the caret is a query", () => {
    expect(emojiQuery("party :ta", 9)).toEqual({ start: 6, query: "ta" });
    expect(emojiQuery(":tada", 5)).toEqual({ start: 0, query: "tada" });
  });
  it("AC-92 c1 · one letter, a time, a link or a colon inside a word isn't", () => {
    expect(emojiQuery("hi :t", 5)).toBeNull();
    expect(emojiQuery("at 10:30", 8)).toBeNull();
    expect(emojiQuery("see http://ex", 13)).toBeNull();
    expect(emojiQuery("word:ta", 7)).toBeNull();
    expect(emojiQuery("done :ta da", 11)).toBeNull();
  });
});

describe("AC-92 · matchEmoji", () => {
  it("AC-92 c2 · names that start with the query come first, shorter first", () => {
    expect(matchEmoji(LIST, "ta").map((e) => e.emoji)).toEqual(["🎉", "🌮"]);
  });
  it("AC-92 c2 · then names or descriptions that contain it", () => {
    expect(matchEmoji(LIST, "up").map((e) => e.emoji)).toEqual(["👍", "🍵"]);
  });
  it("AC-92 c2 · at most the limit", () => {
    expect(matchEmoji(LIST, "t", 2)).toHaveLength(2);
  });
});

describe("AC-92 · insertEmoji", () => {
  it("AC-92 c3 · replaces the typed query with the character and puts the caret after it", () => {
    expect(insertEmoji("yay :ta!", { start: 4, query: "ta" }, 7, "🎉")).toEqual({
      value: "yay 🎉!",
      caret: 4 + "🎉".length,
    });
  });
});

describe("AC-92 · the dataset", () => {
  it("AC-92 c4 · only standard Unicode emoji, each with a shortcode; :tada: is there", async () => {
    const list = await loadEmoji();
    expect(list.length).toBeGreaterThan(1500);
    expect(list.find((entry) => entry.names.includes("tada"))?.emoji).toBe("🎉");
    expect(
      standardOnly([{ emoji: "", names: ["octocat"], description: "", category: "" }]),
    ).toEqual([]);
    for (const entry of list)
      expect(entry.emoji).toMatch(/\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u);
  });
});
