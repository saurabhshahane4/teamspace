import type { Row } from "./apply";

// AC-78 grouping and AC-79 date dividers (docs/plans/slice-16.md §3.1). Pure: the message list,
// the direct-message list and the thread panel all lay out their rows with `layoutMessages`, and
// the day is always the reader's day (AC-59 time zone), never the server's.

/** AC-78: a message within this long after the previous one, by the same author, joins its group. */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

export type LayoutItem =
  /** AC-79: before the first message of each day; `key` is the day as YYYY-MM-DD. */
  | { type: "day"; key: string; label: string }
  /** AC-27: above the first unread message of the visit. */
  | { type: "new-messages" }
  | {
      type: "message";
      row: Row;
      /** AC-78: shown without avatar and name; the time sits in the gutter on hover or focus. */
      grouped: boolean;
      /** The first message of a group (globals.css spaces groups apart, by density). */
      groupStart: boolean;
    };

interface LayoutOptions {
  /** An IANA zone (the reader's profile, else the browser's); see `readerZone`. */
  zone: string;
  now: Date;
  /** The row the "New messages" line goes above (AC-27). */
  firstUnreadId?: string | null;
}

/** The zone to lay out in: the given one if this runtime knows it, else UTC. */
export function readerZone(zone: string | null | undefined): string {
  if (!zone) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return zone;
  } catch {
    return "UTC";
  }
}

const keyFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar day of `at` in `zone`, as YYYY-MM-DD (AC-79). */
export function dayKey(at: string | Date, zone: string): string {
  const safe = readerZone(zone);
  let format = keyFormats.get(safe);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone: safe,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    keyFormats.set(safe, format);
  }
  const parts = format.formatToParts(typeof at === "string" ? new Date(at) : at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Days from `a` to `b` (both YYYY-MM-DD), by the calendar: a DST change never shifts it. */
function daysBetween(a: string, b: string): number {
  const utc = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * AC-79: "Today", "Yesterday", the weekday for the 5 days before that ("Monday"), and otherwise
 * "Monday, 30 November", with the year when it isn't the current one. A day 7 days ago would
 * share today's weekday, so it gets its date.
 */
export function dayLabel(key: string, now: Date, zone: string): string {
  const today = dayKey(now, zone);
  const ago = daysBetween(key, today);
  const [y, m, d] = key.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  if (ago > 1 && ago < 7) return weekday;
  const year = key.slice(0, 4) === today.slice(0, 4) ? "" : ` ${y}`;
  return `${weekday}, ${d} ${MONTHS[m - 1]}${year}`;
}

/** A row that never joins a group and that nothing joins: a system line, a failure, a placeholder. */
function standsAlone(row: Row): boolean {
  return row.kind === "system" || row.status === "failed" || row.deleted;
}

/**
 * The list as the reader sees it, oldest first: a day divider before each new day, the "New
 * messages" line before the first unread, and each message marked grouped or not (AC-78). A
 * divider of either kind, another author, more than 5 minutes, a system line, a failed message
 * or a deleted placeholder starts a new group. Grouping doesn't depend on Comfortable or Compact
 * (AC-68); only the gaps do, in CSS.
 */
export function layoutMessages(rows: readonly Row[], options: LayoutOptions): LayoutItem[] {
  const zone = readerZone(options.zone);
  const items: LayoutItem[] = [];
  let previous: Row | null = null;
  let previousDay: string | null = null;
  for (const row of rows) {
    const day = dayKey(row.createdAt, zone);
    let broken = false;
    if (day !== previousDay) {
      items.push({ type: "day", key: day, label: dayLabel(day, options.now, zone) });
      previousDay = day;
      broken = true;
    }
    if (options.firstUnreadId && row.id === options.firstUnreadId) {
      items.push({ type: "new-messages" });
      broken = true;
    }
    const gap = previous ? Date.parse(row.createdAt) - Date.parse(previous.createdAt) : -1;
    const grouped =
      !broken &&
      previous !== null &&
      !standsAlone(row) &&
      !standsAlone(previous) &&
      previous.author.id === row.author.id &&
      gap >= 0 &&
      gap <= GROUP_WINDOW_MS;
    items.push({ type: "message", row, grouped, groupStart: !grouped });
    previous = row;
  }
  return items;
}
