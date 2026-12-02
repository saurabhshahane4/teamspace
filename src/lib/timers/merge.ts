// AC-94 · Activity's "Reminder" items come from `reminder_feed`, beside `activity_feed` (ADR-0025:
// additive, activity_feed is unchanged). Both page newest first on the same keyset, (time, id), and
// take the same cursor, so one page of the merged feed is the newest `size` of both pages.

export interface Keyed {
  at: string;
  id: string;
}

/** Newer first; ties by id, descending, as the SQL's `order by time desc, id desc`. */
export function compareKeys(a: Keyed, b: Keyed): number {
  const time = Date.parse(b.at) - Date.parse(a.at);
  if (time !== 0) return time;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * The first `size` items of two lists that were each read with the same cursor and a limit of
 * `size + 1`, and the cursor for the next page (null when both lists are used up).
 */
export function mergePages<A extends Keyed, B extends Keyed>(
  first: readonly A[],
  second: readonly B[],
  size: number,
): { items: (A | B)[]; next: Keyed | null } {
  const all = [...first, ...second].sort(compareKeys);
  const items = all.slice(0, size);
  const last = items.at(-1);
  return { items, next: all.length > size && last ? { at: last.at, id: last.id } : null };
}
