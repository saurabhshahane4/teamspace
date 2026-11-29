import { describe, expect, it } from "vitest";
import { CLEAR_CHOICES, clearAtFor, describeClear, statusInForce } from "./status";

// AC-58 · when a status clears (docs/plans/slice-13.md Q-S13-2, Q-S13-3). Dates are built from local
// parts so the tests hold in any zone the machine runs in, as the do-not-disturb ones do.
describe("clearAtFor", () => {
  const evening = new Date(2026, 10, 29, 22, 15, 30); // Sunday 29 November 2026, 22:15:30 local
  const midweek = new Date(2026, 11, 2, 10, 0, 0); // Wednesday 2 December 2026

  it("AC-58 c1 · offers the five choices in order", () => {
    expect(CLEAR_CHOICES.map((choice) => choice.value)).toEqual([
      "never",
      "30m",
      "1h",
      "today",
      "week",
    ]);
  });

  it("AC-58 c1 · don't clear is null; 30 minutes and 1 hour are from now", () => {
    expect(clearAtFor("never", evening)).toBeNull();
    expect(clearAtFor("30m", evening)?.getTime()).toBe(evening.getTime() + 30 * 60_000);
    expect(clearAtFor("1h", evening)?.getTime()).toBe(evening.getTime() + 60 * 60_000);
  });

  it("AC-58 c1 · today ends at the next local midnight, even at 23:59", () => {
    expect(clearAtFor("today", evening)).toEqual(new Date(2026, 10, 30, 0, 0, 0, 0));
    expect(clearAtFor("today", new Date(2026, 11, 31, 23, 59))).toEqual(
      new Date(2027, 0, 1, 0, 0, 0, 0),
    );
  });

  it("AC-58 c1 · this week ends at the next Monday 00:00, local; on a Sunday that is tomorrow", () => {
    expect(clearAtFor("week", midweek)).toEqual(new Date(2026, 11, 7, 0, 0, 0, 0));
    expect(clearAtFor("week", evening)).toEqual(new Date(2026, 10, 30, 0, 0, 0, 0));
    expect(clearAtFor("week", new Date(2026, 10, 30, 8, 0))).toEqual(
      new Date(2026, 11, 7, 0, 0, 0, 0),
    ); // a Monday
  });

  it("AC-58 c2 · every choice is inside what the server accepts (under 8 days)", () => {
    for (const choice of CLEAR_CHOICES) {
      const at = clearAtFor(choice.value, midweek);
      if (at) expect(at.getTime() - midweek.getTime()).toBeLessThan(8 * 86_400_000);
    }
  });
});

describe("describeClear", () => {
  const now = new Date(2026, 10, 29, 14, 0, 0);

  it("AC-58 c1 · reads as 'doesn't clear', a time today, or a day and time", () => {
    expect(describeClear(null, now, "en-US")).toBe("doesn't clear");
    expect(describeClear(new Date(2026, 10, 29, 17, 0), now, "en-US")).toBe("clears at 5:00 PM");
    expect(describeClear(new Date(2026, 10, 30, 0, 0), now, "en-US")).toMatch(/^clears tomorrow /);
    expect(describeClear(new Date(2026, 11, 7, 0, 0), now, "en-US")).toMatch(/^clears Mon /);
  });
});

describe("statusInForce", () => {
  const now = new Date("2026-11-29T12:00:00Z");

  it("AC-58 c4 · a status without an end is in force; one with an end is until it passes", () => {
    expect(statusInForce({ clearAt: null }, now)).toBe(true);
    expect(statusInForce({ clearAt: "2026-11-29T12:00:01Z" }, now)).toBe(true);
    expect(statusInForce({ clearAt: "2026-11-29T12:00:00Z" }, now)).toBe(false);
    expect(statusInForce({ clearAt: "2026-11-29T11:00:00Z" }, now)).toBe(false);
  });
});
