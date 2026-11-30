import type { Pick } from "@/lib/messages/compose";

// AC-62 · unsent composer text, kept in the browser (docs/plans/slice-8.md Q-S8-12, Q-S8-13).
// Nothing here reaches the server: message text lives only in `message`. A draft is stored under
// `teamspace:draft:v1:{userId}:{workspaceId}:{channelId}[:{parentMessageId}]`, so it follows the
// person, not the browser, and a thread has a draft of its own.

export interface Draft {
  text: string;
  /** Mentions picked from the menu, so a restored draft still sends real mentions (ADR-0007). */
  picks: Pick[];
}

export const EMPTY_DRAFT: Draft = { text: "", picks: [] };

const PREFIX = "teamspace:draft:v1:";
/** A draft is at most a long message; anything larger is not ours. */
const MAX_TEXT = 20_000;

/** The storage key of a channel's composer, or of a thread's when `parentId` is given. */
export function draftKey(
  userId: string,
  workspaceId: string,
  channelId: string,
  parentId?: string,
): string {
  return `${PREFIX}${userId}:${workspaceId}:${channelId}${parentId ? `:${parentId}` : ""}`;
}

/** The parts of `Storage` the store uses. */
export interface DraftStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DraftStore {
  /** The draft under `key`; the same object while it hasn't changed. */
  read(key: string): Draft;
  /** Stores a draft; empty or whitespace-only text clears it. */
  write(key: string, draft: Draft): void;
  /** Whether any draft's key is `prefix` or starts with `prefix:` (a channel and its threads). */
  hasAny(prefix: string): boolean;
  subscribe(listener: () => void): () => void;
  /** Tells subscribers the storage changed (a write from another tab). */
  notify(): void;
}

/** Parses a stored value; anything that isn't a draft of ours is no draft. */
function parse(raw: string | null): Draft {
  if (!raw) return EMPTY_DRAFT;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return EMPTY_DRAFT;
    const { text, picks } = value as { text?: unknown; picks?: unknown };
    if (typeof text !== "string" || text.length > MAX_TEXT) return EMPTY_DRAFT;
    if (!Array.isArray(picks)) return EMPTY_DRAFT;
    const valid = picks.filter(
      (pick): pick is Pick =>
        typeof pick === "object" &&
        pick !== null &&
        typeof (pick as Pick).id === "string" &&
        typeof (pick as Pick).name === "string",
    );
    return text.trim() === "" ? EMPTY_DRAFT : { text, picks: valid };
  } catch {
    return EMPTY_DRAFT;
  }
}

/**
 * A draft store over `storage` (the browser's localStorage), with a memory copy for when storage
 * is missing, blocked or full: the draft then lives as long as the page does.
 */
export function createDraftStore(storage: DraftStorage | null): DraftStore {
  const memory = new Map<string, string>();
  const listeners = new Set<() => void>();
  /** The last object handed out per key, so unchanged drafts compare equal (useSyncExternalStore). */
  const snapshots = new Map<string, { raw: string | null; draft: Draft }>();

  const rawOf = (key: string): string | null => {
    try {
      const stored = storage?.getItem(key) ?? null;
      if (stored !== null) return stored;
    } catch {
      // Blocked storage: the memory copy is all there is.
    }
    return memory.get(key) ?? null;
  };

  const keys = (): string[] => {
    const found = new Set(memory.keys());
    try {
      for (let index = 0; storage && index < storage.length; index++) {
        const key = storage.key(index);
        if (key) found.add(key);
      }
    } catch {
      // Blocked storage.
    }
    return [...found];
  };

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    read(key) {
      const raw = rawOf(key);
      const known = snapshots.get(key);
      if (known && known.raw === raw) return known.draft;
      const draft = parse(raw);
      snapshots.set(key, { raw, draft });
      return draft;
    },
    write(key, draft) {
      const empty = draft.text.trim() === "";
      try {
        if (empty) storage?.removeItem(key);
        else storage?.setItem(key, JSON.stringify({ text: draft.text, picks: draft.picks }));
        if (storage) memory.delete(key);
        else if (empty) memory.delete(key);
        else memory.set(key, JSON.stringify(draft));
      } catch {
        // Full or blocked: keep it for this page.
        if (empty) memory.delete(key);
        else memory.set(key, JSON.stringify(draft));
      }
      notify();
    },
    hasAny(prefix) {
      return keys().some(
        (key) =>
          (key === prefix || key.startsWith(`${prefix}:`)) && parse(rawOf(key)).text.trim() !== "",
      );
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    notify,
  };
}
