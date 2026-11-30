// AC-71 · "Last active" in the Members list: how long ago, in the coarsest unit that fits.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

/** "Never" without a time; "Just now" under a minute; then minutes, hours, days, weeks or months. */
export function lastActiveText(iso: string | null, now: number): string {
  if (iso === null) return "Never";
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "Never";
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return "Just now";
  if (ago < HOUR) return plural(Math.floor(ago / MINUTE), "minute");
  if (ago < DAY) return plural(Math.floor(ago / HOUR), "hour");
  if (ago < 14 * DAY) return plural(Math.floor(ago / DAY), "day");
  if (ago < 60 * DAY) return plural(Math.floor(ago / (7 * DAY)), "week");
  return plural(Math.floor(ago / (30 * DAY)), "month");
}
