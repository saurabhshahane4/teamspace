// AC-54 · the do-not-disturb choices and their end times (docs/plans/slice-11.md Q-S11-13). The
// browser works them out in its own time zone and sends an ISO time; the server doesn't know zones.

export type TimedChoice = "30m" | "1h" | "tomorrow";
export type DndChoiceValue = TimedChoice | "indefinite";

export const DND_CHOICES: { value: DndChoiceValue; label: string }[] = [
  { value: "30m", label: "30 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "tomorrow", label: "Until tomorrow" },
  { value: "indefinite", label: "Until I turn it off" },
];

/** The hour "tomorrow" ends at, local time: 09:00 the next calendar day. */
export const TOMORROW_HOUR = 9;

/** When a timed choice ends, from `now`, in the time zone of the machine running this. */
export function dndUntil(choice: TimedChoice, now: Date): Date {
  switch (choice) {
    case "30m":
      return new Date(now.getTime() + 30 * 60_000);
    case "1h":
      return new Date(now.getTime() + 60 * 60_000);
    case "tomorrow":
      // Calendar arithmetic, not +24 h, so a DST change can't move it off 09:00.
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, TOMORROW_HOUR, 0, 0, 0);
  }
}

/** "3:30 PM" or "tomorrow 9:00 AM": how an end reads under "Do not disturb is on until …". */
export function describeEnd(until: Date, now: Date, locale?: string): string {
  const time = until.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  if (until.toDateString() === now.toDateString()) return time;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (until.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
  return `${until.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
}
