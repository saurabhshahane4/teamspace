// AC-92 · emoji by shortcode. The data is `gemoji` (MIT; GitHub's list of standard Unicode emoji
// and their Slack-style names such as `tada`, Q-S19-8), loaded lazily the first time it's needed so
// it stays out of the first page load. Only standard Unicode emoji: no custom images (§3.4).

export interface EmojiEntry {
  emoji: string;
  /** Shortcodes without colons, the first one preferred: ["tada"]. */
  names: string[];
  description: string;
  category: string;
}

/** The `:query` being typed before the caret: where its colon is and what follows it. */
export interface EmojiQuery {
  start: number;
  query: string;
}

/** At least two characters after the colon (AC-92), and the colon starts a word. */
const QUERY = /(?:^|[\s([{"'])(:([a-z0-9_+-]{2,32}))$/i;

/** The shortcode being typed just before the caret, or null. "10:30" and "http://" aren't. */
export function emojiQuery(text: string, caret: number): EmojiQuery | null {
  const before = text.slice(0, caret);
  const match = QUERY.exec(before);
  if (!match) return null;
  const query = match[2].toLowerCase();
  if (!/[a-z]/.test(query)) return null; // ":30" isn't a shortcode
  return { start: caret - match[1].length, query };
}

/**
 * Up to `limit` emoji for a query: a name that starts with it first (shorter names first), then
 * any name or the description containing it.
 */
export function matchEmoji(list: readonly EmojiEntry[], query: string, limit = 8): EmojiEntry[] {
  const q = query.toLowerCase();
  const scored: { entry: EmojiEntry; score: number; index: number }[] = [];
  list.forEach((entry, index) => {
    let score = Infinity;
    for (const name of entry.names) {
      if (name === q) score = Math.min(score, 0);
      else if (name.startsWith(q)) score = Math.min(score, 1 + name.length / 100);
      else if (name.includes(q)) score = Math.min(score, 3);
    }
    if (score === Infinity && entry.description.toLowerCase().includes(q)) score = 4;
    if (score !== Infinity) scored.push({ entry, score, index });
  });
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.slice(0, limit).map((item) => item.entry);
}

/** Replaces the `:query` before the caret with the emoji; returns the text and the new caret. */
export function insertEmoji(
  text: string,
  query: EmojiQuery,
  caret: number,
  emoji: string,
): { value: string; caret: number } {
  const value = text.slice(0, query.start) + emoji + text.slice(caret);
  return { value, caret: query.start + emoji.length };
}

/** Inserts an emoji at the selection (the picker), replacing any selected text. */
export function insertAt(
  text: string,
  start: number,
  end: number,
  emoji: string,
): { value: string; caret: number } {
  return { value: text.slice(0, start) + emoji + text.slice(end), caret: start + emoji.length };
}

const PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

/** Keeps entries that are Unicode emoji with at least one shortcode. */
export function standardOnly(list: readonly EmojiEntry[]): EmojiEntry[] {
  return list.filter((entry) => entry.names.length > 0 && PICTOGRAPH.test(entry.emoji));
}

let loading: Promise<EmojiEntry[]> | null = null;

/** The emoji list, imported on first use (its own chunk) and kept for the page's life. */
export function loadEmoji(): Promise<EmojiEntry[]> {
  loading ??= import("gemoji")
    .then((module) => standardOnly(module.gemoji))
    .catch((error) => {
      loading = null;
      throw error;
    });
  return loading;
}
