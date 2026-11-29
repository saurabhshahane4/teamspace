import { describe, expect, it } from "vitest";
import {
  isDndNow,
  isScheduledDnd,
  minutesToTime,
  timeToMinutes,
  type DndSchedule,
} from "./schedule";

// AC-67 · the do-not-disturb schedule: days of the week and a daily window in the person's time
// zone, which may cross midnight and belongs to the day it starts on (Q-S14-15).

const weekdays = (start: string, end: string, days = [1, 2, 3, 4, 5]): DndSchedule => ({
  enabled: true,
  days,
  startMinute: timeToMinutes(start)!,
  endMinute: timeToMinutes(end)!,
});
// 2026-11-30 is a Monday.
const at = (iso: string) => new Date(iso);

describe("timeToMinutes and minutesToTime", () => {
  it("AC-67 c4 · convert HH:MM to minutes after midnight and back, and refuse anything else", () => {
    expect(timeToMinutes("00:00")).toBe(0);
    expect(timeToMinutes("22:30")).toBe(1350);
    expect(timeToMinutes("23:59")).toBe(1439);
    for (const bad of ["24:00", "9:00", "09:60", "9am", "", "09:00:00", "-1:00"])
      expect(timeToMinutes(bad)).toBeNull();
    expect(minutesToTime(1350)).toBe("22:30");
    expect(minutesToTime(5)).toBe("00:05");
  });
});

describe("isScheduledDnd", () => {
  it("AC-67 c4 · is off with no schedule, a disabled one or no days", () => {
    expect(isScheduledDnd(null, "UTC", at("2026-11-30T12:00:00Z"))).toBe(false);
    expect(
      isScheduledDnd(
        { ...weekdays("09:00", "17:00"), enabled: false },
        "UTC",
        at("2026-11-30T12:00:00Z"),
      ),
    ).toBe(false);
    expect(
      isScheduledDnd(
        { ...weekdays("09:00", "17:00"), days: [] },
        "UTC",
        at("2026-11-30T12:00:00Z"),
      ),
    ).toBe(false);
  });

  it("AC-67 c4 · a same-day window is on from its start up to, not including, its end, on its days only", () => {
    const schedule = weekdays("12:00", "14:00");
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T11:59:00Z"))).toBe(false);
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T12:00:00Z"))).toBe(true);
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T13:59:59Z"))).toBe(true);
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T14:00:00Z"))).toBe(false);
    // Saturday 2026-12-05 is not a listed day
    expect(isScheduledDnd(schedule, "UTC", at("2026-12-05T12:30:00Z"))).toBe(false);
  });

  it("AC-67 c4 · a window across midnight belongs to the day it starts on", () => {
    const schedule = weekdays("22:00", "07:00"); // Monday to Friday nights
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T21:59:00Z"))).toBe(false); // Monday 21:59
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T23:00:00Z"))).toBe(true); // Monday 23:00
    expect(isScheduledDnd(schedule, "UTC", at("2026-12-01T06:59:00Z"))).toBe(true); // Tuesday 06:59, Monday's window
    expect(isScheduledDnd(schedule, "UTC", at("2026-12-01T07:00:00Z"))).toBe(false); // Tuesday 07:00
    // Friday night runs into Saturday morning, Saturday night doesn't start one
    expect(isScheduledDnd(schedule, "UTC", at("2026-12-05T03:00:00Z"))).toBe(true); // Saturday 03:00
    expect(isScheduledDnd(schedule, "UTC", at("2026-12-05T23:00:00Z"))).toBe(false); // Saturday 23:00
    expect(isScheduledDnd(schedule, "UTC", at("2026-12-06T03:00:00Z"))).toBe(false); // Sunday 03:00
    // Monday 03:00 follows Sunday, which isn't a listed day
    expect(isScheduledDnd(schedule, "UTC", at("2026-11-30T03:00:00Z"))).toBe(false);
  });

  it("AC-67 c4 · uses the person's time zone, not the viewer's", () => {
    const schedule = weekdays("22:00", "07:00");
    const instant = at("2026-11-30T17:00:00Z"); // Monday 17:00 UTC
    expect(isScheduledDnd(schedule, "UTC", instant)).toBe(false);
    expect(isScheduledDnd(schedule, "Asia/Kolkata", instant)).toBe(true); // 22:30 IST on Monday: in the window
    expect(isScheduledDnd(schedule, "Asia/Kolkata", at("2026-11-30T16:30:00Z"))).toBe(true); // 22:00 IST
    expect(isScheduledDnd(schedule, "Asia/Kolkata", at("2026-11-30T16:29:00Z"))).toBe(false);
    expect(isScheduledDnd(schedule, "Pacific/Auckland", at("2026-11-30T09:00:00Z"))).toBe(true); // 22:00 NZDT Monday
    // the same instant is a different weekday far apart: Sunday 15:00 UTC is Monday 04:00 in Auckland
    const monday = weekdays("00:00", "08:00", [1]);
    expect(isScheduledDnd(monday, "Pacific/Auckland", at("2026-11-29T15:00:00Z"))).toBe(true);
    expect(isScheduledDnd(monday, "UTC", at("2026-11-29T15:00:00Z"))).toBe(false);
  });

  it("AC-67 c4 · follows daylight saving: 22:00 in New York is 03:00 UTC in November and 02:00 in summer", () => {
    const schedule = weekdays("22:00", "23:00", [1, 2, 3, 4, 5, 6, 0]);
    expect(isScheduledDnd(schedule, "America/New_York", at("2026-11-30T03:30:00Z"))).toBe(true); // EST, 22:30 Sunday
    expect(isScheduledDnd(schedule, "America/New_York", at("2026-07-14T02:30:00Z"))).toBe(true); // EDT, 22:30 Monday
    expect(isScheduledDnd(schedule, "America/New_York", at("2026-07-14T03:30:00Z"))).toBe(false); // 23:30 EDT
  });

  it("AC-67 c4 · an unknown or missing time zone falls back to UTC instead of throwing", () => {
    const schedule = weekdays("12:00", "14:00");
    expect(isScheduledDnd(schedule, "Mars/Olympus", at("2026-11-30T13:00:00Z"))).toBe(true);
    expect(isScheduledDnd(schedule, null, at("2026-11-30T13:00:00Z"))).toBe(true);
  });
});

describe("isDndNow", () => {
  const schedule = weekdays("12:00", "14:00");
  it("AC-67 c5 · is on when the manual state or the schedule says so, and off when neither does", () => {
    const noon = at("2026-11-30T13:00:00Z");
    const evening = at("2026-11-30T18:00:00Z");
    expect(isDndNow({ until: null }, null, "UTC", evening)).toBe(true); // until turned off
    expect(isDndNow({ until: "2026-11-30T19:00:00Z" }, null, "UTC", evening)).toBe(true);
    expect(isDndNow({ until: "2026-11-30T17:00:00Z" }, null, "UTC", evening)).toBe(false); // ended
    expect(isDndNow(null, schedule, "UTC", noon)).toBe(true);
    expect(isDndNow(null, schedule, "UTC", evening)).toBe(false);
    expect(isDndNow(null, null, "UTC", noon)).toBe(false);
  });
});
