import { describe, expect, it } from "vitest";
import { dndUntil, DND_CHOICES } from "./tomorrow";

// AC-54 · the end times of the do-not-disturb choices, in the browser's time zone (Q-S11-13).
// Dates are built from local parts so the tests hold in any zone the machine runs in.
describe("dndUntil", () => {
  const evening = new Date(2026, 10, 29, 22, 15, 30); // 29 November 2026, 22:15:30 local

  it("AC-54 c1 · 30 minutes is half an hour from now", () => {
    expect(dndUntil("30m", evening).getTime()).toBe(evening.getTime() + 30 * 60_000);
  });

  it("AC-54 c1 · 1 hour is an hour from now", () => {
    expect(dndUntil("1h", evening).getTime()).toBe(evening.getTime() + 60 * 60_000);
  });

  it("AC-54 c1 · tomorrow is 09:00 the next calendar day, local time", () => {
    expect(dndUntil("tomorrow", evening)).toEqual(new Date(2026, 10, 30, 9, 0, 0, 0));
  });

  it("AC-54 c1 · tomorrow after midnight is still the next calendar day, not the same morning", () => {
    const night = new Date(2026, 10, 30, 1, 0, 0);
    expect(dndUntil("tomorrow", night)).toEqual(new Date(2026, 10, 31, 9, 0, 0, 0));
  });

  it("AC-54 c1 · tomorrow rolls over the end of a month and a year", () => {
    expect(dndUntil("tomorrow", new Date(2026, 11, 31, 12, 0))).toEqual(
      new Date(2027, 0, 1, 9, 0, 0, 0),
    );
  });

  it("AC-54 c1 · every end the browser can send is inside the server's 72 hour limit", () => {
    for (const choice of DND_CHOICES) {
      if (choice.value === "indefinite") continue;
      const hours = (dndUntil(choice.value, evening).getTime() - evening.getTime()) / 3_600_000;
      expect(hours).toBeGreaterThan(0);
      expect(hours).toBeLessThanOrEqual(72);
    }
  });

  it("AC-54 c1 · the choices are the four of the PRD, the last one without an end", () => {
    expect(DND_CHOICES.map((c) => c.label)).toEqual([
      "30 minutes",
      "1 hour",
      "Until tomorrow",
      "Until I turn it off",
    ]);
  });
});
