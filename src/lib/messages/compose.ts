// Composer side of ADR-0007 mentions (AC-22). The text area shows "@Display Name"; a person picked
// from the MentionMenu is sent as a `<@user_id>` token, so only picks become mentions, never text
// typed to look like one.

export interface MentionQuery {
  /** Index of the "@" in the text. */
  start: number;
  /** What follows the "@", up to the caret. */
  prefix: string;
}

export interface Pick {
  id: string;
  name: string;
}

/** The "@prefix" being typed right before the caret, or null. "@" must start a word. */
export function mentionQuery(text: string, caret: number): MentionQuery | null {
  const match = /(^|\s)@([^\s@<>]{0,40})$/u.exec(text.slice(0, caret));
  if (!match) return null;
  return { start: match.index + match[1].length, prefix: match[2] };
}

/** Replaces the query with "@Name " and returns the new text and caret position. */
export function insertMention(text: string, query: MentionQuery, caret: number, name: string) {
  const inserted = `@${name} `;
  return {
    value: text.slice(0, query.start) + inserted + text.slice(caret),
    caret: query.start + inserted.length,
  };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The stored body: each "@Name" of a picked person becomes `<@id>`. "@" must start a word and the
 * name must end one; the longest picked name wins.
 */
export function encodeMentions(text: string, picks: Pick[]): string {
  if (picks.length === 0) return text;
  const ids = new Map(picks.map((pick) => [pick.name, pick.id]));
  const names = [...ids.keys()].sort((a, b) => b.length - a.length).map(escape);
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_@])@(${names.join("|")})(?![\\p{L}\\p{N}_])`, "gu");
  return text.replace(pattern, (_match, before: string, name: string) => {
    return `${before}<@${ids.get(name)}>`;
  });
}
