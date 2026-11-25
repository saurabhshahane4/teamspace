/** docs/api.md §3.5, AC-41: the server's limit, checked by post_message and edit_message. */
export const MAX_MESSAGE_LENGTH = 4000;
/** SCR-04 "Near length limit": the counter shows from here. */
export const COUNTER_FROM = 3500;

const format = (n: number) => n.toLocaleString("en-US");

/**
 * The composer's length state (AC-41). Counts code points of the trimmed text, as the server's
 * `char_length` does after the contract trims the body.
 */
export function composerLimit(text: string) {
  const count = [...text.trim()].length;
  return {
    count,
    counter: count >= COUNTER_FROM ? `${format(count)} / ${format(MAX_MESSAGE_LENGTH)}` : null,
    over: count > MAX_MESSAGE_LENGTH,
  };
}
