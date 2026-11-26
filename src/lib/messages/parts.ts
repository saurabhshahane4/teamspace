// ADR-0007 · a message body is plain text in which `<@user_id>` marks a mention. The UI renders
// parts as text nodes and mention chips only, never HTML (security rule 7): angle brackets that
// aren't a full mention token stay text.

export type Part = { type: "text"; text: string } | { type: "mention"; userId: string };

const TOKEN = /<@([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})>/g;

/** Splits a body into text and mention parts, in order. Ids are lower-cased, as in the database. */
export function toParts(body: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const match of body.matchAll(TOKEN)) {
    if (match.index > at) parts.push({ type: "text", text: body.slice(at, match.index) });
    parts.push({ type: "mention", userId: match[1].toLowerCase() });
    at = match.index + match[0].length;
  }
  if (at < body.length) parts.push({ type: "text", text: body.slice(at) });
  return parts;
}

/** The stored body for a list of parts: mentions become `<@id>` tokens. */
export function toBody(parts: Part[]): string {
  return parts.map((part) => (part.type === "text" ? part.text : `<@${part.userId}>`)).join("");
}

/**
 * The distinct user ids in a body's mention tokens, sorted: `Message.mentions` (api.md §3.5,
 * docs/plans/slice-5.md Q-S5-6), the same list as `private.mention_ids`.
 */
export function mentionIds(body: string): string[] {
  const ids = new Set<string>();
  for (const part of toParts(body)) if (part.type === "mention") ids.add(part.userId);
  return [...ids].sort();
}
