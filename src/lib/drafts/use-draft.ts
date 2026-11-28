"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  createDraftStore,
  type Draft,
  type DraftStorage,
  type DraftStore,
  EMPTY_DRAFT,
} from "./store";

// AC-62 · the browser's draft store and the hooks that read it. The store is created on first use
// in the browser (the server never has one): `useSyncExternalStore` renders the empty draft on the
// server and the stored one right after hydration, and keeps every composer, the sidebar's marks
// and other tabs (the `storage` event) in step.

let store: DraftStore | null = null;

function browserStore(): DraftStore {
  if (store) return store;
  let storage: DraftStorage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Blocked (private window, site data off): drafts then live as long as the page.
  }
  const created = createDraftStore(storage);
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key.startsWith("teamspace:draft:")) created.notify();
  });
  store = created;
  return created;
}

const subscribe = (listener: () => void) => browserStore().subscribe(listener);

/** The draft under `key` and a setter that stores it; empty text clears it (Q-S8-13). */
export function useDraft(key: string): [Draft, (next: Draft) => void] {
  const draft = useSyncExternalStore(
    subscribe,
    () => browserStore().read(key),
    () => EMPTY_DRAFT,
  );
  const set = useCallback((next: Draft) => browserStore().write(key, next), [key]);
  return [draft, set];
}

/** Whether a channel has a draft, in its composer or in one of its threads (Q-S8-14). */
export function useHasDraft(prefix: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => browserStore().hasAny(prefix),
    () => false,
  );
}
