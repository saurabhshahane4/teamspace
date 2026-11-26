import { describe, expect, it } from "vitest";
import { encodeMentions, insertMention, mentionQuery } from "./compose";

const PRIYA = "a0000000-0000-4000-8000-000000000002";
const PRIYA_K = "a0000000-0000-4000-8000-000000000009";

describe("composer mentions", () => {
  it("AC-22 · mentionQuery finds the @prefix right before the caret", () => {
    expect(mentionQuery("hello @pr", 9)).toEqual({ start: 6, prefix: "pr" });
    expect(mentionQuery("@", 1)).toEqual({ start: 0, prefix: "" });
    expect(mentionQuery("mail me@acme", 12)).toBeNull();
    expect(mentionQuery("hello @pr there", 15)).toBeNull();
    expect(mentionQuery("hello", 5)).toBeNull();
  });

  it("AC-22 · insertMention replaces the query with @Name and a space", () => {
    expect(insertMention("hi @pr", { start: 3, prefix: "pr" }, 6, "Priya")).toEqual({
      value: "hi @Priya ",
      caret: 10,
    });
    expect(insertMention("@pr rest", { start: 0, prefix: "pr" }, 3, "Priya")).toEqual({
      value: "@Priya  rest",
      caret: 7,
    });
  });

  it("AC-22 · encodeMentions sends picked names as <@id> tokens", () => {
    const picks = [{ id: PRIYA, name: "Priya" }];
    expect(encodeMentions("hi @Priya, look", picks)).toBe(`hi <@${PRIYA}>, look`);
    expect(encodeMentions("@Priya @Priya", picks)).toBe(`<@${PRIYA}> <@${PRIYA}>`);
    // Not picked, or only a prefix of a longer word: plain text.
    expect(encodeMentions("hi @Vikram and @Priyanka", picks)).toBe("hi @Vikram and @Priyanka");
    expect(encodeMentions("mail priya@Priya", picks)).toBe("mail priya@Priya");
  });

  it("AC-22 · encodeMentions prefers the longest picked name", () => {
    const picks = [
      { id: PRIYA, name: "Priya" },
      { id: PRIYA_K, name: "Priya K" },
    ];
    expect(encodeMentions("@Priya K and @Priya", picks)).toBe(`<@${PRIYA_K}> and <@${PRIYA}>`);
  });
});
