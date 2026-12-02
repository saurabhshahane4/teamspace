// AC-95 · the reply summary under a parent message: the most recent repliers, the count and
// "Last reply" with a relative time in the reader's zone (AC-59, the same zone as the day dividers).

import { dayKey, readerZone } from "./layout";

/** At most this many repliers' faces. */
export const REPLIERS_SHOWN = 3;

export interface Replier {
  id: string;
  displayName: string;
  avatarColor: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

/** The day before `key` (YYYY-MM-DD), as a key. */
function previousDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * "just now", "5 minutes ago", "2 hours ago" (the same day), "yesterday" (the reader's previous
 * calendar day), then "1 Dec", with the year when it isn't this year.
 */
export function lastReplyText(at: string, now: Date, zone: string): string {
  const when = new Date(at);
  const ago = now.getTime() - when.getTime();
  if (ago < MINUTE) return "just now";
  if (ago < HOUR) return plural(Math.floor(ago / MINUTE), "minute");
  const safe = readerZone(zone);
  const today = dayKey(now, safe);
  const day = dayKey(when, safe);
  if (day === today) return plural(Math.floor(ago / HOUR), "hour");
  if (day === previousDay(today)) return "yesterday";
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: safe,
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(when);
}

/** Up to 3 different authors of `replies`, the most recent reply's author first. */
export function recentRepliers(
  replies: readonly { author: Replier; seq: number }[],
  max = REPLIERS_SHOWN,
): Replier[] {
  const seen = new Set<string>();
  const out: Replier[] = [];
  for (const reply of [...replies].sort((a, b) => b.seq - a.seq)) {
    if (seen.has(reply.author.id)) continue;
    seen.add(reply.author.id);
    out.push(reply.author);
    if (out.length === max) break;
  }
  return out;
}

const count = new Intl.NumberFormat("en-GB");

/** "1 reply", "3 replies". */
export function replyCountText(n: number): string {
  return `${count.format(n)} ${n === 1 ? "reply" : "replies"}`;
}
