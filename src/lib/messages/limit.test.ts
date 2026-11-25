import { describe, expect, it } from "vitest";
import { composerLimit, MAX_MESSAGE_LENGTH } from "./limit";

// AC-41 · SCR-04 "Near length limit": counter "n / 4,000" from 3,500 characters; Send disabled
// above 4,000. Characters are counted as the server counts them (code points, after trimming).
describe("composerLimit", () => {
  it("AC-41 · no counter at 3,499 characters", () => {
    expect(composerLimit("a".repeat(3499))).toEqual({
      count: 3499,
      counter: null,
      over: false,
    });
  });

  it("AC-41 · shows the counter from 3,500 characters", () => {
    expect(composerLimit("a".repeat(3500))).toEqual({
      count: 3500,
      counter: "3,500 / 4,000",
      over: false,
    });
  });

  it("AC-41 · 4,000 characters is still allowed", () => {
    expect(composerLimit("a".repeat(4000))).toMatchObject({
      counter: "4,000 / 4,000",
      over: false,
    });
  });

  it("AC-41 · 4,001 characters is over the limit", () => {
    expect(composerLimit("a".repeat(4001))).toMatchObject({ counter: "4,001 / 4,000", over: true });
  });

  it("AC-41 · counts code points, not UTF-16 units, and ignores surrounding whitespace", () => {
    expect(composerLimit("😀".repeat(4000)).over).toBe(false);
    expect(composerLimit(`  ${"a".repeat(4000)}  \n`).over).toBe(false);
    expect(MAX_MESSAGE_LENGTH).toBe(4000);
  });
});
