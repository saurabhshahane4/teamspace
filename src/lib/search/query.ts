// Search box text → what `search_messages` takes (AC-48, ADR-0018). Pure, so it is unit-tested
// against odd input. The database sanitises again (`private.search_tsquery`): this parser decides
// what the person meant, the function guarantees nothing typed can break the query.

/** The most the search box looks at, so a pasted wall of text can't build a huge query. */
export const MAX_QUERY_LENGTH = 300;
export const MAX_WORDS = 10;
export const MAX_PHRASES = 5;

export interface ParsedQuery {
  /** Whole words that must all appear (lower case, letters, digits and `_` only). */
  words: string[];
  /** Quoted phrases: their words must appear next to each other, in order. */
  phrases: string[];
  /** The word still being typed (the last one, unless the text ends in a space or a quote). */
  prefix: string | null;
  /** `in:#name`: a channel name without the `#`, lower case. */
  inChannel: string | null;
  /** `from:@name` or `from:@"first last"`: the start of a display name, as typed. */
  from: string | null;
}

const PIECE = /[^\p{L}\p{N}_]+/u;

/** Letters, digits and `_` only: what the tsvector parser keeps of a word (`foo-bar` → foo, bar). */
function pieces(text: string): string[] {
  return text
    .toLowerCase()
    .split(PIECE)
    .filter((piece) => piece !== "");
}

/** Splits on spaces, keeping "quoted text" together (an unclosed quote runs to the end). */
function tokenize(text: string): { text: string; quoted: boolean }[] {
  const tokens: { text: string; quoted: boolean }[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/u.test(text[i])) {
      i++;
    } else if (text[i] === '"') {
      const end = text.indexOf('"', i + 1);
      const stop = end === -1 ? text.length : end;
      tokens.push({ text: text.slice(i + 1, stop), quoted: true });
      i = stop + 1;
    } else {
      let j = i;
      // A filter value may be quoted: from:@"Priya Sharma".
      while (j < text.length && !/\s/u.test(text[j])) {
        if (text[j] === '"') {
          const end = text.indexOf('"', j + 1);
          j = end === -1 ? text.length : end + 1;
        } else {
          j++;
        }
      }
      tokens.push({ text: text.slice(i, j), quoted: false });
      i = j;
    }
  }
  return tokens;
}

const unquote = (value: string) => value.replace(/^"/, "").replace(/"$/, "");

export function parseQuery(input: string): ParsedQuery {
  const text = input.slice(0, MAX_QUERY_LENGTH);
  const result: ParsedQuery = { words: [], phrases: [], prefix: null, inChannel: null, from: null };
  const tokens = tokenize(text);
  // Whether the last token is a plain word being typed: no trailing space, not quoted.
  let lastWord: string | null = null;

  for (const [index, token] of tokens.entries()) {
    const isLast = index === tokens.length - 1;
    if (token.quoted) {
      const phrase = pieces(token.text);
      if (phrase.length === 1 && result.words.length < MAX_WORDS) result.words.push(phrase[0]);
      else if (phrase.length > 1 && result.phrases.length < MAX_PHRASES)
        result.phrases.push(phrase.join(" "));
      continue;
    }
    const filter = /^(in|from):(.*)$/isu.exec(token.text);
    if (filter) {
      const raw = filter[2];
      if (filter[1].toLowerCase() === "in") {
        const name = unquote(raw.replace(/^#/, "")).trim().toLowerCase();
        if (name !== "") result.inChannel = name;
      } else {
        const name = unquote(raw.replace(/^@/, "")).trim();
        if (name !== "") result.from = name;
      }
      continue;
    }
    for (const [i, piece] of pieces(token.text).entries()) {
      if (result.words.length < MAX_WORDS) result.words.push(piece);
      if (isLast && i === pieces(token.text).length - 1) lastWord = piece;
    }
  }

  // The word being typed matches by prefix (`deplo` finds "deploy"), unless the text ends in a
  // space or a closing quote: then it was finished.
  if (lastWord !== null && !/[\s"]$/u.test(text) && result.words.at(-1) === lastWord) {
    result.prefix = result.words.pop()!;
  }
  return result;
}

/** Nothing to look for: filters alone don't search (docs/screens.md SCR-08 "Add a word"). */
export function isEmptyQuery(query: ParsedQuery): boolean {
  return query.words.length === 0 && query.phrases.length === 0 && query.prefix === null;
}

/**
 * The strings to mark in a result's text: whole words, phrases (each word) and the prefix. A
 * match is a word that equals one of them, or starts with the prefix.
 */
export function highlightTerms(query: ParsedQuery): { exact: Set<string>; prefix: string | null } {
  const exact = new Set(query.words);
  for (const phrase of query.phrases) for (const word of phrase.split(" ")) exact.add(word);
  return { exact, prefix: query.prefix };
}
