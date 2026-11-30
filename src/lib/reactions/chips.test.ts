import { describe, expect, it } from "vitest";
import { chipsOf, type Reaction, whoReacted } from "./chips";

// AC-46 · the chips of a message from its reactions.

const ME = "a0000000-0000-4000-8000-000000000004";
const at = (n: number) => `2026-11-28T10:00:0${n}Z`;
const reaction = (emoji: string, userId: string, name: string | null, n: number): Reaction => ({
  emoji,
  userId,
  name,
  createdAt: at(n),
});

describe("AC-46 · chipsOf", () => {
  it("AC-46 · counts per emoji, in the order each emoji first appeared", () => {
    const chips = chipsOf(
      [
        reaction("🎉", "u2", "Meera", 3),
        reaction("👍", "u3", "Priya", 1),
        reaction("👍", "u4", "Arjun", 2),
      ],
      ME,
    );
    expect(chips.map((chip) => [chip.emoji, chip.count])).toEqual([
      ["👍", 2],
      ["🎉", 1],
    ]);
  });

  it("AC-46 · highlights an emoji the viewer used, and names the viewer 'You'", () => {
    const [thumbs, party] = chipsOf(
      [
        reaction("👍", "u3", "Priya", 1),
        reaction("👍", ME, "Vikram", 2),
        reaction("🎉", "u2", "Meera", 3),
      ],
      ME,
    );
    expect(thumbs).toEqual({ emoji: "👍", count: 2, mine: true, names: ["Priya", "You"] });
    expect(party.mine).toBe(false);
  });

  it("AC-46 · a reactor the viewer can't read is 'Someone'", () => {
    expect(chipsOf([reaction("👍", "u9", null, 1)], ME)[0].names).toEqual(["Someone"]);
  });

  it("AC-46 · no reactions, no chips", () => {
    expect(chipsOf([], ME)).toEqual([]);
  });
});

describe("AC-46 · whoReacted", () => {
  it("AC-46 · lists up to ten names, then 'and n more'", () => {
    expect(whoReacted(["Priya", "You"])).toBe("Priya, You");
    const twelve = Array.from({ length: 12 }, (_, i) => `P${i + 1}`);
    expect(whoReacted(twelve.slice(0, 10))).toBe(twelve.slice(0, 10).join(", "));
    expect(whoReacted(twelve)).toBe(`${twelve.slice(0, 10).join(", ")} and 2 more`);
  });
});
