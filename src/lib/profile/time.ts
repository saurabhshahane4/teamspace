// AC-59 · another person's local time on their profile (docs/plans/slice-13.md Q-S13-8). Formatted
// from the zone's name each time, so daylight saving is the browser's to know, never ours.

/** The zone's offset from UTC at `at`, in minutes (330 for Asia/Kolkata), or null for an unknown name. */
export function offsetMinutes(timeZone: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    }).formatToParts(at);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((candidate) => candidate.type === type)?.value);
    const local = Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour") % 24,
      part("minute"),
      part("second"),
    );
    const minutes = Math.round((local - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
    return Number.isFinite(minutes) ? minutes : null;
  } catch {
    return null;
  }
}

/** "9:30 PM" in the zone, in the viewer's locale; null for an unknown name. */
export function formatLocalTime(now: Date, timeZone: string, locale?: string): string | null {
  try {
    return (
      new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone })
        .format(now)
        // Newer engines put a narrow no-break space before "PM": plain spaces read and compare better.
        .replace(/[  ]/g, " ")
    );
  } catch {
    return null;
  }
}

/** "5 h 30 min ahead of you", "2 h behind you" or "same time as you"; null if either zone is unusable. */
export function compareToViewer(now: Date, theirZone: string, viewerZone: string): string | null {
  const theirs = offsetMinutes(theirZone, now);
  const mine = offsetMinutes(viewerZone, now);
  if (theirs === null || mine === null) return null;
  const difference = theirs - mine;
  if (difference === 0) return "same time as you";
  const hours = Math.floor(Math.abs(difference) / 60);
  const minutes = Math.abs(difference) % 60;
  const span = [hours > 0 ? `${hours} h` : "", minutes > 0 ? `${minutes} min` : ""]
    .filter(Boolean)
    .join(" ");
  return `${span} ${difference > 0 ? "ahead of" : "behind"} you`;
}

/** The browser's own time zone name, or null when it can't say. */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
