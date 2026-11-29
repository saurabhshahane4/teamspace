import { toParts } from "@/lib/messages/parts";

// AC-51, AC-52 · a message body as plain text for an Activity row or a notification. Mention tokens
// become "@Name"; everything else is text, never HTML (security rule 7): the callers render it as a
// React text node or hand it to `new Notification`, which doesn't interpret markup.

/**
 * Plain text of at most `max` characters: whitespace collapsed, `<@id>` shown as `@Name` (`@someone`
 * when the reader can't see that person), cut on a word where it can, with an ellipsis.
 */
export function plainText(body: string, names: ReadonlyMap<string, string>, max = 160): string {
  const text = toParts(body)
    .map((part) => (part.type === "text" ? part.text : `@${names.get(part.userId) ?? "someone"}`))
    .join("")
    .replace(/\s+/gu, " ")
    .trim();
  if (text.length <= max) return text;
  let cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  if (space > max / 2 && text[max] !== " ") cut = cut.slice(0, space);
  return `${cut.trimEnd()}…`;
}
