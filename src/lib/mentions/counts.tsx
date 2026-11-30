"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useSupabase } from "@/lib/realtime/provider";

// AC-23 · the sidebar's mention badges. The first counts come from `sidebar_state` on the server;
// afterwards the provider re-reads `sidebar_state` under RLS whenever something may have changed
// them: `mention.created` on user:{id}, a seen batch in this tab, a seen batch in another tab of
// the same browser (BroadcastChannel), or the tab becoming visible again. Counts are never
// computed from an event's content (security rule 3).

const TAB_CHANNEL = "teamspace:mentions";

interface MentionCounts {
  counts: Record<string, number>;
  /** Re-reads every channel's mention count. */
  refresh: () => Promise<void>;
  /** Tells the other tabs of this browser to re-read theirs (after mentions were seen). */
  announce: () => void;
}

const MentionCountsContext = createContext<MentionCounts | null>(null);

export function useMentionCounts() {
  return useContext(MentionCountsContext);
}

export function MentionCountsProvider({
  workspaceId,
  initial,
  children,
}: {
  workspaceId: string;
  initial: Record<string, number>;
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const [counts, setCounts] = useState(initial);
  const latest = useRef(0);
  const tabs = useRef<BroadcastChannel | null>(null);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const [channels, dms] = await Promise.all([
      supabase.rpc("sidebar_state", { ws: workspaceId }),
      supabase.rpc("dm_state", { ws: workspaceId }), // AC-23 counts in direct messages too (AC-45)
    ]);
    if (channels.error || dms.error || request !== latest.current) return;
    const rows = [...(channels.data ?? []), ...(dms.data ?? [])];
    setCounts(Object.fromEntries(rows.map((row) => [row.id, row.mention_count])));
  }, [supabase, workspaceId]);

  // A server re-render (router.refresh after a membership change) brings a new channel list.
  useEffect(() => {
    void refresh();
  }, [initial, refresh]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(TAB_CHANNEL);
    channel.onmessage = () => void refresh();
    tabs.current = channel;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      channel.close();
      tabs.current = null;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ counts, refresh, announce: () => tabs.current?.postMessage("seen") }),
    [counts, refresh],
  );
  return <MentionCountsContext.Provider value={value}>{children}</MentionCountsContext.Provider>;
}

/** handoff §2 Badge, mention variant: the count, "99+" above 99. Live inside the provider. */
export function MentionBadge({ channelId, initial }: { channelId: string; initial: number }) {
  const live = useMentionCounts();
  const count = live ? (live.counts[channelId] ?? initial) : initial;
  if (count <= 0) return null;
  return (
    <span
      data-mention-badge
      className="ml-auto shrink-0 rounded-pill bg-badge-bg px-150 small text-badge-text"
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only">{count === 1 ? " mention" : " mentions"}</span>
    </span>
  );
}
