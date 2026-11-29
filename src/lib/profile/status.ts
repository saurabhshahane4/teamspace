// AC-58 · when a status clears (docs/plans/slice-13.md Q-S13-2, Q-S13-3). The browser works the end
// out in its own time zone and sends an ISO time; the server only checks it is ahead and under 8 days.

export type ClearChoice = "never" | "30m" | "1h" | "today" | "week";

/** The emoji the status picker offers; the server accepts any single emoji (Q-S13-1). */
export const STATUS_EMOJI = [
  "🌴",
  "🏠",
  "💻",
  "📅",
  "🎯",
  "☕",
  "🍽️",
  "🚌",
  "🤒",
  "🎧",
  "✈️",
  "🔕",
  "🎉",
  "✅",
  "🧘",
  "🚧",
] as const;

export const CLEAR_CHOICES: { value: ClearChoice; label: string }[] = [
  { value: "never", label: "Don't clear" },
  { value: "30m", label: "30 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
];

/**
 * When a choice ends, from `now`, in the time zone of the machine running this; null for "don't
 * clear". "Today" ends at the next midnight and "this week" at the next Monday 00:00. Calendar
 * arithmetic, not +24 h, so a daylight-saving change can't move them off midnight.
 */
export function clearAtFor(choice: ClearChoice, now: Date): Date | null {
  switch (choice) {
    case "never":
      return null;
    case "30m":
      return new Date(now.getTime() + 30 * 60_000);
    case "1h":
      return new Date(now.getTime() + 60 * 60_000);
    case "today":
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    case "week": {
      // getDay(): Sunday 0 … Saturday 6. Days until the next Monday: 1 on a Sunday, 7 on a Monday.
      const days = (8 - now.getDay()) % 7 || 7;
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 0, 0, 0, 0);
    }
  }
}

/** "doesn't clear", "clears at 5:00 PM", "clears tomorrow 12:00 AM" or "clears Mon 12:00 AM". */
export function describeClear(clearAt: Date | null, now: Date, locale?: string): string {
  if (clearAt === null) return "doesn't clear";
  const time = clearAt
    .toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
    .replace(/[  ]/g, " ");
  if (clearAt.toDateString() === now.toDateString()) return `clears at ${time}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (clearAt.toDateString() === tomorrow.toDateString()) return `clears tomorrow ${time}`;
  return `clears ${clearAt.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
}

/** Is a status still showing? One without an end always is; one with an end until it passes. */
export function statusInForce(status: { clearAt: string | null }, now: Date): boolean {
  return status.clearAt === null || Date.parse(status.clearAt) > now.getTime();
}
