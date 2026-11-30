// AC-67 · the do-not-disturb schedule (docs/plans/slice-14.md Q-S14-15): days of the week and a
// daily window in the person's time zone. A window with its end before its start crosses midnight
// and belongs to the day it starts on. Pure, so every client can work out the moon on an avatar
// and the notification decision from the same row (docs/data-model.md §4.7i).

export interface DndSchedule {
  enabled: boolean;
  /** 0 (Sunday) to 6 (Saturday). */
  days: readonly number[];
  startMinute: number;
  endMinute: number;
}

/** "22:30" → 1350, or null when it isn't an HH:MM time. */
export function timeToMinutes(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** 1350 → "22:30". */
export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The weekday (0 Sunday) and the minutes since midnight at `now` in `timeZone` (UTC when unknown). */
export function localParts(now: Date, timeZone: string | null): { day: number; minute: number } {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone ?? "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  const parts = Object.fromEntries(formatter.formatToParts(now).map((p) => [p.type, p.value]));
  return {
    day: Math.max(0, WEEKDAYS.indexOf(parts.weekday)),
    minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
  };
}

/** True when the schedule says do not disturb at `now`. */
export function isScheduledDnd(
  schedule: DndSchedule | null,
  timeZone: string | null,
  now: Date,
): boolean {
  if (!schedule || !schedule.enabled || schedule.days.length === 0) return false;
  const { day, minute } = localParts(now, timeZone);
  const { startMinute: start, endMinute: end } = schedule;
  if (start === end) return false;
  if (start < end) return schedule.days.includes(day) && minute >= start && minute < end;
  // Across midnight: tonight's window (from its start) and the tail of yesterday's (up to its end).
  const yesterday = (day + 6) % 7;
  return (
    (schedule.days.includes(day) && minute >= start) ||
    (schedule.days.includes(yesterday) && minute < end)
  );
}

/** The manual do-not-disturb row, as `isDndActive` reads it. */
export interface ManualDnd {
  until: string | null;
}

/**
 * Do not disturb right now: the manual state (a row without an end, or with one ahead) or the
 * schedule. Browser notifications and the moon mark both ask this.
 */
export function isDndNow(
  manual: ManualDnd | null,
  schedule: DndSchedule | null,
  timeZone: string | null,
  now: Date,
): boolean {
  if (manual) {
    if (manual.until === null) return true;
    const at = Date.parse(manual.until);
    if (Number.isFinite(at) && at > now.getTime()) return true;
  }
  return isScheduledDnd(schedule, timeZone, now);
}
