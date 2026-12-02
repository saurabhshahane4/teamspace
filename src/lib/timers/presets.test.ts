import { describe, expect, it } from "vitest";
import { checkTimerTime, notSentReason } from "@/lib/contracts/timers";
import {
  fromLocalInput,
  localParts,
  nextMondayAt9,
  reminderPresets,
  schedulePresets,
  tomorrowAt9,
  zonedTime,
} from "./presets";

// AC-93, AC-94 · preset times in the reader's time zone (AC-59), across zones and DST.

const iso = (date: Date) => date.toISOString();

describe("AC-93 · schedule presets", () => {
  it("AC-93 c6 · 30 minutes, tomorrow 9:00 and next Monday 9:00 in Kolkata", () => {
    // Wednesday 2 December 2026, 22:00 in Kolkata (16:30 UTC).
    const now = new Date("2026-12-02T16:30:00Z");
    const [thirty, tomorrow, monday] = schedulePresets(now, "Asia/Kolkata");
    expect(iso(thirty.at)).toBe("2026-12-02T17:00:00.000Z");
    expect(iso(tomorrow.at)).toBe("2026-12-03T03:30:00.000Z"); // 09:00 IST
    expect(iso(monday.at)).toBe("2026-12-07T03:30:00.000Z");
  });

  it("AC-93 c6 · the same instant gives a different 'tomorrow' in another zone", () => {
    // 16:30 UTC is still Wednesday morning in Los Angeles.
    const now = new Date("2026-12-02T16:30:00Z");
    expect(iso(tomorrowAt9(now, "America/Los_Angeles"))).toBe("2026-12-03T17:00:00.000Z");
    // 01:00 UTC Thursday is still Wednesday evening there: tomorrow is Thursday.
    expect(iso(tomorrowAt9(new Date("2026-12-03T01:00:00Z"), "America/Los_Angeles"))).toBe(
      "2026-12-03T17:00:00.000Z",
    );
  });

  it("AC-93 c6 · tomorrow 9:00 stays 9:00 across a daylight-saving change", () => {
    // New York springs forward on Sunday 8 March 2026; the evening before, tomorrow is 9:00 EDT.
    expect(iso(tomorrowAt9(new Date("2026-03-08T02:00:00Z"), "America/New_York"))).toBe(
      "2026-03-08T13:00:00.000Z",
    );
    // London falls back on Sunday 25 October 2026: 9:00 GMT.
    expect(iso(tomorrowAt9(new Date("2026-10-24T18:00:00Z"), "Europe/London"))).toBe(
      "2026-10-25T09:00:00.000Z",
    );
  });

  it("AC-93 c6 · on a Monday, next Monday is a week later; on a Sunday, the next day", () => {
    const monday = new Date("2026-12-07T06:00:00Z"); // Monday 11:30 IST
    expect(localParts(nextMondayAt9(monday, "Asia/Kolkata"), "Asia/Kolkata")).toMatchObject({
      day: 14,
      hour: 9,
      weekday: 1,
    });
    const sunday = new Date("2026-12-06T06:00:00Z");
    expect(localParts(nextMondayAt9(sunday, "Asia/Kolkata"), "Asia/Kolkata")).toMatchObject({
      day: 7,
      hour: 9,
    });
  });
});

describe("AC-94 · reminder presets", () => {
  it("AC-94 c6 · 20 minutes, 1 hour, 3 hours, tomorrow 9:00 and next week", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    const presets = reminderPresets(now, "UTC");
    expect(presets.map((p) => p.id)).toEqual(["20m", "1h", "3h", "tomorrow", "week"]);
    expect(presets.map((p) => iso(p.at))).toEqual([
      "2026-12-02T10:20:00.000Z",
      "2026-12-02T11:00:00.000Z",
      "2026-12-02T13:00:00.000Z",
      "2026-12-03T09:00:00.000Z",
      "2026-12-07T09:00:00.000Z",
    ]);
  });
});

describe("AC-93 · custom date and time", () => {
  it("AC-93 c7 · a typed date and time are read in the reader's zone", () => {
    expect(iso(fromLocalInput("2026-12-25", "08:15", "Asia/Kolkata")!)).toBe(
      "2026-12-25T02:45:00.000Z",
    );
    expect(iso(fromLocalInput("2026-07-01", "09:00", "Europe/London")!)).toBe(
      "2026-07-01T08:00:00.000Z",
    );
  });
  it("AC-93 c7 · a time in a spring-forward gap moves forward; a repeated one takes the first", () => {
    expect(iso(zonedTime("America/New_York", 2026, 3, 8, 2, 30))).toBe("2026-03-08T07:30:00.000Z");
    expect(iso(zonedTime("America/New_York", 2026, 11, 1, 1, 30))).toBe("2026-11-01T05:30:00.000Z");
  });
  it("AC-93 c7 · unreadable input is null", () => {
    expect(fromLocalInput("2026-13-01", "09:00", "UTC")).toBeNull();
    expect(fromLocalInput("tomorrow", "09:00", "UTC")).toBeNull();
  });
  it("AC-93 c7 · in the future and at most 120 days ahead", () => {
    const now = Date.parse("2026-12-02T10:00:00Z");
    expect(checkTimerTime(now - 1, now)).toBe("Choose a time in the future.");
    expect(checkTimerTime(now + 60_000, now)).toBeNull();
    expect(checkTimerTime(now + 121 * 86_400_000, now)).toBe("Choose a time within 120 days.");
  });
});

describe("AC-93 · the Not sent line", () => {
  it("AC-93 c4 · lost access reads 'you can't post there any more'", () => {
    for (const code of ["channel_not_found", "not_a_member"])
      expect(notSentReason(code)).toBe("Not sent: you can't post there any more.");
    expect(notSentReason("invalid_parent")).toBe("Not sent: the thread it replied to was deleted.");
  });
});
