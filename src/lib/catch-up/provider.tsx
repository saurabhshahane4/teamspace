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
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";
import { readThreadUnreadCount, readUnreadConversationCount } from "./read";

// AC-89 · the Unreads and Threads entries' marks, live on every workspace page (docs/plans/
// slice-18.md §3.3). The first counts come from the server; afterwards anything on the person's own
// topic that may change them re-reads them under RLS: `read_state.updated` (a read or a "Mark
// unread" in any tab), `dm.message.created`, `mention.created`, `membership.changed`,
// `mute.changed`, `activity.created` (a reply in a followed thread) and `thread.changed` (a follow
// or a thread read mark), a rejoin, and the tab becoming visible again. Events never carry text and
// the counts are never computed from them (security rule 3). `version` rises with every re-read so
// the Unreads and Threads screens re-read their lists too. Exported for the app rail (AC-82,
// Slice 16), which shows the same marks.

const EVENTS = new Set([
  "read_state.updated",
  "dm.message.created",
  "mention.created",
  "membership.changed",
  "mute.changed",
  "activity.created",
  "thread.changed",
]);

export interface CatchUpCounts {
  /** Conversations listed in Unreads (AC-86). */
  unreads: number;
  /** Followed threads with unread replies (AC-87). */
  threads: number;
  /** Rises each time something may have changed either view. */
  version: number;
  refresh: () => Promise<void>;
}

const CatchUpContext = createContext<CatchUpCounts | null>(null);

/** null outside a workspace layout: the entries show no mark. */
export function useCatchUpCounts() {
  return useContext(CatchUpContext);
}

export function CatchUpProvider({
  workspaceId,
  initial,
  children,
}: {
  workspaceId: string;
  initial: { unreads: number; threads: number };
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const [counts, setCounts] = useState(initial);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [unreads, threads] = await Promise.all([
        readUnreadConversationCount(supabase, workspaceId),
        readThreadUnreadCount(supabase, workspaceId),
      ]);
      if (request !== latest.current) return;
      setCounts({ unreads, threads });
      setVersion((v) => v + 1);
    } catch {
      // The marks stay as they were; the next event or visibility change reads again.
    }
  }, [supabase, workspaceId]);

  // A reply that mentions you in a conversation sends several events: one read.
  const soon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void refresh(), 150);
  }, [refresh]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useUserEvents((event) => {
    if (EVENTS.has(event)) soon();
  }, soon);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") soon();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [soon]);

  const value = useMemo(
    () => ({ unreads: counts.unreads, threads: counts.threads, version, refresh }),
    [counts, version, refresh],
  );
  return <CatchUpContext.Provider value={value}>{children}</CatchUpContext.Provider>;
}
