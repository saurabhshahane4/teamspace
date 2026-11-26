// AC-25 · typing on channel:{id} (ADR-0003; docs/api.md §5): a client sends at most one `typing`
// event every 3 s while its composer has text; receivers show a person for 5 s after their last
// event, or until their message arrives. Labels from docs/screens.md SCR-04.

export const TYPING_SEND_MS = 3000;
export const TYPING_EXPIRY_MS = 5000;

/**
 * Returns the composer's input handler: called with the composer's text on each change, it calls
 * `send` when there's text and the last send was at least 3 s ago.
 */
export function createTypingSender(
  send: () => void,
  { intervalMs = TYPING_SEND_MS, now = () => Date.now() } = {},
): (text: string) => void {
  let last = -Infinity;
  return (text) => {
    if (text.trim() === "") return;
    const at = now();
    if (at - last < intervalMs) return;
    last = at;
    send();
  };
}

export interface TypingList {
  /** A `typing` event from this user: shown for the next 5 s. */
  typing(userId: string): void;
  /** Their message arrived: they're no longer typing. */
  messageFrom(userId: string): void;
  /** The user ids typing now, in the order they started. */
  current(): string[];
  stop(): void;
}

/** Who's typing in one channel. `onChange` gets the ids whenever the list changes. */
export function createTypingList(
  onChange: (userIds: string[]) => void,
  { expiryMs = TYPING_EXPIRY_MS } = {},
): TypingList {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const current = () => [...timers.keys()];

  const drop = (userId: string) => {
    const timer = timers.get(userId);
    if (timer === undefined) return;
    clearTimeout(timer);
    timers.delete(userId);
    onChange(current());
  };

  return {
    typing(userId) {
      const known = timers.has(userId);
      if (known) clearTimeout(timers.get(userId));
      timers.set(
        userId,
        setTimeout(() => drop(userId), expiryMs),
      );
      if (!known) onChange(current());
    },
    messageFrom: drop,
    current,
    stop() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}

/** "Arjun is typing…", "Several people are typing…", or "" when nobody is. */
export function typingLabel(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is typing…`;
  return "Several people are typing…";
}
