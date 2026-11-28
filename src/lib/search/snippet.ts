import { highlightTerms, type ParsedQuery } from "./query";

// The part of a message a search result shows, with the matched words marked (AC-48,
// docs/screens.md SCR-08, ADR-0018). The result is plain data: the component renders each part as
// a React text node, or inside `<mark>`. Message text is never parsed as HTML (security rule 7),
// and `ts_headline`, which returns HTML, is not used.

export interface SnippetPart {
  text: string;
  match: boolean;
}

export interface Snippet {
  parts: SnippetPart[];
  /** The text goes on before the first part: show an ellipsis. */
  before: boolean;
  /** The text goes on after the last part. */
  after: boolean;
}

const WORD = /[\p{L}\p{N}_]+/gu;
const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}_]/u.test(char);

/** How much text to show before the first match. */
const LEAD = 40;

export function snippet(body: string, query: ParsedQuery, max = 160): Snippet {
  const text = body.replace(/\s+/gu, " ").trim();
  const { exact, prefix } = highlightTerms(query);

  // Where the matched words are: a whole word that was typed, or a word that starts with the one
  // being typed.
  const ranges: [number, number][] = [];
  for (const match of text.matchAll(WORD)) {
    const word = match[0].toLowerCase();
    if (exact.has(word) || (prefix !== null && word.startsWith(prefix))) {
      const at = match.index ?? 0;
      ranges.push([at, at + match[0].length]);
    }
  }

  // Start a little before the first match, on a word boundary; end on one too.
  let start = 0;
  if (ranges.length > 0 && ranges[0][1] > max) {
    start = Math.max(0, ranges[0][0] - LEAD);
    if (start > 0 && isWordChar(text[start - 1]) && isWordChar(text[start])) {
      while (start < ranges[0][0] && isWordChar(text[start])) start++;
    }
    while (start < ranges[0][0] && text[start] === " ") start++;
  }
  let end = Math.min(text.length, start + max);
  if (end < text.length && isWordChar(text[end - 1]) && isWordChar(text[end])) {
    const floor = ranges.find(([from]) => from >= start)?.[1] ?? start;
    let cut = end;
    while (cut > floor && isWordChar(text[cut - 1])) cut--;
    if (cut > floor) end = cut;
  }
  while (end > start && text[end - 1] === " ") end--;

  const parts: SnippetPart[] = [];
  let at = start;
  for (const [from, to] of ranges) {
    if (to <= start || from >= end) continue;
    const a = Math.max(from, start);
    const b = Math.min(to, end);
    if (a > at) parts.push({ text: text.slice(at, a), match: false });
    parts.push({ text: text.slice(a, b), match: true });
    at = b;
  }
  if (at < end) parts.push({ text: text.slice(at, end), match: false });
  return { parts, before: start > 0, after: end < text.length };
}
