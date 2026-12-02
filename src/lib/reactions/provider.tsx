"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSupabase } from "@/lib/realtime/provider";
import type { Reaction } from "./chips";

// AC-46 · what the open channel (and its thread panel) knows about reactions. Rows are read under
// RLS for the messages on screen, in one batched query, with the reactor's name. `reaction.changed`
// carries a message id only (security rule 3), so the channel screen asks for that message to be
// read again; after a rejoin every watched message is. A click is applied at once and reverted if
// the request fails (docs/plans/slice-8.md Q-S8-5, §5 risks).

interface ReactionsValue {
  viewerId: string;
  /** The viewer can post here, so they can react; previewers of a public channel only look. */
  canReact: boolean;
  /** The reactions of a message, oldest first. Empty until read. */
  reactionsOf: (messageId: string) => readonly Reaction[];
  /** Asks for a message's reactions to be read (and kept current) while mounted; returns the cleanup. */
  watch: (messageId: string) => () => void;
  /** Adds the viewer's reaction, or removes it when they already reacted with that emoji. */
  toggle: (messageId: string, emoji: string) => void;
}

const ReactionsContext = createContext<ReactionsValue | null>(null);

/** null outside a channel screen (a component rendered alone): no chips, no picker. */
export function useReactions() {
  return useContext(ReactionsContext);
}

export function ReactionsProvider({
  value,
  children,
}: {
  value: ReactionsValue;
  children: ReactNode;
}) {
  return <ReactionsContext.Provider value={value}>{children}</ReactionsContext.Provider>;
}

export interface ReactionsStore {
  value: ReactionsValue;
  /** A `reaction.changed` event: read that message again if it's on screen. */
  refresh: (messageId: string) => void;
  /** After a rejoin: read every message on screen again. */
  refreshAll: () => void;
}

/** The reactions state of one channel screen. `viewerName` labels the viewer's own optimistic rows. */
export function useReactionsStore(viewerId: string, canReact: boolean): ReactionsStore {
  const supabase = useSupabase();
  const [byMessage, setByMessage] = useState<ReadonlyMap<string, readonly Reaction[]>>(new Map());
  const watched = useRef(new Map<string, number>());
  const loaded = useRef(new Set<string>());
  const queue = useRef(new Set<string>());
  /** The newest read started for each message; an older read that finishes later is dropped. */
  const generation = useRef(new Map<string, number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef(byMessage);
  useEffect(() => {
    current.current = byMessage;
  });

  const read = useCallback(
    async (ids: string[]) => {
      // Reads for one message can overlap (an event arrives while the last read is in flight) and
      // finish out of order; only the newest may write, or a stale count stays on screen.
      const started = new Map(
        ids.map((id) => {
          const n = (generation.current.get(id) ?? 0) + 1;
          generation.current.set(id, n);
          return [id, n] as const;
        }),
      );
      const { data, error } = await supabase
        .from("reaction")
        .select(
          "message_id, emoji, user_id, created_at, reactor:profile!reaction_user_id_fkey(display_name)",
        )
        .in("message_id", ids)
        .order("created_at", { ascending: true });
      if (error) return;
      setByMessage((previous) => {
        const next = new Map(previous);
        const fresh = new Map<string, Reaction[]>(ids.map((id) => [id, []]));
        for (const row of data ?? [])
          fresh.get(row.message_id)?.push({
            emoji: row.emoji,
            userId: row.user_id,
            name: row.reactor?.display_name ?? null,
            createdAt: row.created_at,
          });
        for (const [id, rows] of fresh)
          if (generation.current.get(id) === started.get(id)) next.set(id, rows);
        return next;
      });
    },
    [supabase],
  );

  /** Batches the ids asked for in the same tick into one read. */
  const schedule = useCallback(
    (messageId: string) => {
      queue.current.add(messageId);
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        const ids = [...queue.current].filter((id) => watched.current.has(id));
        queue.current.clear();
        for (let at = 0; at < ids.length; at += 100) void read(ids.slice(at, at + 100));
      }, 0);
    },
    [read],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  const watch = useCallback(
    (messageId: string) => {
      watched.current.set(messageId, (watched.current.get(messageId) ?? 0) + 1);
      if (!loaded.current.has(messageId)) {
        loaded.current.add(messageId);
        schedule(messageId);
      }
      return () => {
        const left = (watched.current.get(messageId) ?? 1) - 1;
        if (left <= 0) {
          watched.current.delete(messageId);
          loaded.current.delete(messageId); // read again if it comes back on screen
        } else watched.current.set(messageId, left);
      };
    },
    [schedule],
  );

  const refresh = useCallback(
    (messageId: string) => {
      if (watched.current.has(messageId)) schedule(messageId);
    },
    [schedule],
  );

  const refreshAll = useCallback(() => {
    for (const id of watched.current.keys()) schedule(id);
  }, [schedule]);

  const toggle = useCallback(
    (messageId: string, emoji: string) => {
      if (!canReact) return;
      const rows = current.current.get(messageId) ?? [];
      const mine = rows.some((row) => row.emoji === emoji && row.userId === viewerId);
      // Applied at once; the event (or the revert below) brings the server's version.
      setByMessage((previous) => {
        const next = new Map(previous);
        const list = previous.get(messageId) ?? [];
        next.set(
          messageId,
          mine
            ? list.filter((row) => !(row.emoji === emoji && row.userId === viewerId))
            : [
                ...list,
                { emoji, userId: viewerId, name: null, createdAt: new Date().toISOString() },
              ],
        );
        return next;
      });
      void fetch(`/api/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`, {
        method: mine ? "DELETE" : "PUT",
      })
        .then((response) => {
          if (!response.ok) schedule(messageId);
        })
        .catch(() => schedule(messageId));
    },
    [canReact, viewerId, schedule],
  );

  const value = useMemo<ReactionsValue>(
    () => ({
      viewerId,
      canReact,
      reactionsOf: (messageId) => byMessage.get(messageId) ?? [],
      watch,
      toggle,
    }),
    [viewerId, canReact, byMessage, watch, toggle],
  );

  return { value, refresh, refreshAll };
}
