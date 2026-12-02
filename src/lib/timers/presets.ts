// AC-93, AC-94 · the preset times of the send menu and of "Remind me", in the reader's time zone
// (AC-59). Pure: every function takes `now` and a zone name, so the rules are tested across zones
// and daylight-saving changes without a browser. Wall-clock times ("tomorrow at 9:00") are found
// in the zone itself, never by adding 24 hours, so a DST change can't move them off 9:00.

export const PRESET_HOUR = 9;

export interface LocalParts {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 Sunday to 6 Saturday. */
  weekday: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The wall-clock fields of an instant in a zone. */
export function localParts(at: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    weekday: "short",
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    weekday: WEEKDAYS.indexOf(get("weekday")),
  };
}

/**
 * The instant at which the zone's clock shows this date and time. In a spring-forward gap (a time
 * that doesn't exist) it moves forward by the gap, as clocks do; in a fall-back overlap it is the
 * first of the two.
 */
export function zonedTime(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  // Two corrections settle every real zone: guess with the offset at the guess, then again.
  let guess = wanted;
  for (let step = 0; step < 3; step++) {
    const shown = localParts(new Date(guess), timeZone);
    const shownUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute);
    const diff = wanted - shownUtc;
    if (diff === 0) break;
    guess += diff;
  }
  // Fall back: the earlier of two instants that show the same time.
  const earlier = guess - 3_600_000;
  const back = localParts(new Date(earlier), timeZone);
  if (
    Date.UTC(back.year, back.month - 1, back.day, back.hour, back.minute) === wanted &&
    earlier < guess
  )
    return new Date(earlier);
  return new Date(guess);
}

/** `days` calendar days after `now`'s date in the zone, at `hour`:00 there. */
function dayAt(now: Date, timeZone: string, days: number, hour: number): Date {
  const today = localParts(now, timeZone);
  // Calendar arithmetic on the date alone (UTC has no DST).
  const date = new Date(Date.UTC(today.year, today.month - 1, today.day + days));
  return zonedTime(
    timeZone,
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    hour,
    0,
  );
}

/** Tomorrow at 9:00 in the zone. */
export function tomorrowAt9(now: Date, timeZone: string): Date {
  return dayAt(now, timeZone, 1, PRESET_HOUR);
}

/** The next Monday at 9:00 in the zone: on a Monday, the one a week later. */
export function nextMondayAt9(now: Date, timeZone: string): Date {
  const { weekday } = localParts(now, timeZone);
  const days = (8 - weekday) % 7 || 7;
  return dayAt(now, timeZone, days, PRESET_HOUR);
}

export interface Preset {
  id: string;
  label: string;
  at: Date;
}

/** AC-93: the send menu's presets. */
export function schedulePresets(now: Date, timeZone: string): Preset[] {
  return [
    { id: "30m", label: "In 30 minutes", at: new Date(now.getTime() + 30 * 60_000) },
    { id: "tomorrow", label: "Tomorrow at 9:00", at: tomorrowAt9(now, timeZone) },
    { id: "monday", label: "Next Monday at 9:00", at: nextMondayAt9(now, timeZone) },
  ];
}

/** AC-94: "Remind me" presets. "Next week" is next Monday at 9:00 (Q-S19-7). */
export function reminderPresets(now: Date, timeZone: string): Preset[] {
  return [
    { id: "20m", label: "In 20 minutes", at: new Date(now.getTime() + 20 * 60_000) },
    { id: "1h", label: "In 1 hour", at: new Date(now.getTime() + 60 * 60_000) },
    { id: "3h", label: "In 3 hours", at: new Date(now.getTime() + 3 * 60 * 60_000) },
    { id: "tomorrow", label: "Tomorrow at 9:00", at: tomorrowAt9(now, timeZone) },
    { id: "week", label: "Next week", at: nextMondayAt9(now, timeZone) },
  ];
}

/**
 * A date (`YYYY-MM-DD`) and time (`HH:MM`) typed in the custom form, read in the zone; null when
 * either can't be read.
 */
export function fromLocalInput(date: string, time: string, timeZone: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  return zonedTime(timeZone, year, month, day, hour, minute);
}

/** The custom form's starting values: one hour from now, on the hour, in the zone. */
export function defaultLocalInput(now: Date, timeZone: string): { date: string; time: string } {
  const next = localParts(new Date(now.getTime() + 60 * 60_000), timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${next.year}-${pad(next.month)}-${pad(next.day)}`,
    time: `${pad(next.hour)}:00`,
  };
}

/** "Tue 3 Dec, 9:00 AM": how a chosen time reads, in the zone and the viewer's locale. */
export function describeTime(at: Date, timeZone: string, locale?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    })
      .format(at)
      .replace(/[  ]/g, " ");
  } catch {
    return at.toISOString();
  }
}
