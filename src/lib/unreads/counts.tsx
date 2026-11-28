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
import type { MessageCreated } from "@/lib/contracts/realtime";
import { useChannelCreated, useSupabase } from "@/lib/realtime/provider";
import { applyUnreadEvent, type UnreadEvent, type UnreadState } from "./index";

// AC-26, AC-27 · the sidebar's unread counts (ADR-0008; docs/plans/slice-6.md 4.2, 4.5). The
// first counts come from `sidebar_state` on the server. Afterwards `message.created` on each
// listed channel's topic raises them, and `read_state.updated` on user:{id} clears them in every
// tab and on every device. The open channel's topic belongs to the channel screen, which passes
// its events on with `onEvent`, as it does the user topic's. When a count can't be settled on the
// client (`applyUnreadEvent` says re-read), and when the tab becomes visible again, the provider
// re-reads `sidebar_state` under RLS. Events only move counts; they never carry content.

interface UnreadCounts {
  counts: UnreadState;
  onEvent: (event: UnreadEvent) => void;
  refresh: () => Promise<void>;
  /** The channel being read now (open, visible, newest in view): its messages don't count. */
  setReading: (channelId: string | null) => void;
}

const UnreadCountsContext = createContext<UnreadCounts | null>(null);

export function useUnreadCounts() {
  return useContext(UnreadCountsContext);
}

const fromServer = (initial: Record<string, number>): UnreadState =>
  Object.fromEntries(
    Object.entries(initial).map(([id, count]) => [id, { count, newestSeq: null }]),
  );

export function UnreadCountsProvider({
  workspaceId,
  viewerId,
  openChannelId,
  initial,
  directIds = [],
  children,
}: {
  workspaceId: string;
  viewerId: string;
  /** The channel screen's channel; its topic is listened to there, not here. */
  openChannelId: string | null;
  /** `sidebar_state.unread_count` per listed channel and `dm_state.unread_count` per conversation. */
  initial: Record<string, number>;
  /**
   * The ids in `initial` that are direct messages. Their counts move from `dm.message.created` on
   * the user's own topic, so they get no topic of their own here: Realtime caps how many topics
   * one connection may join (Q-S9-20).
   */
  directIds?: readonly string[];
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const [counts, setCounts] = useState<UnreadState>(() => fromServer(initial));
  const counted = useRef(counts);
  const reading = useRef<string | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    // Channels and direct messages count the same way (AC-26, AC-45): two reads under RLS.
    const [channels, dms] = await Promise.all([
      supabase.rpc("sidebar_state", { ws: workspaceId }),
      supabase.rpc("dm_state", { ws: workspaceId }),
    ]);
    if (channels.error || dms.error || request !== latest.current) return;
    const rows = [...(channels.data ?? []), ...(dms.data ?? [])];
    const next = fromServer(Object.fromEntries(rows.map((r) => [r.id, r.unread_count])));
    counted.current = next;
    setCounts(next);
  }, [supabase, workspaceId]);

  const onEvent = useCallback(
    (event: UnreadEvent) => {
      const result = applyUnreadEvent(counted.current, event, {
        viewerId,
        readingChannelId: reading.current,
      });
      if (result.counts !== counted.current) {
        counted.current = result.counts;
        setCounts(result.counts);
      }
      if (result.reread) void refresh();
    },
    [viewerId, refresh],
  );

  // A server re-render (router.refresh after a membership change) brings a new channel list.
  useEffect(() => {
    void refresh();
  }, [initial, refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const value = useMemo(
    () => ({
      counts,
      onEvent,
      refresh,
      setReading: (channelId: string | null) => {
        reading.current = channelId;
      },
    }),
    [counts, onEvent, refresh],
  );
  const listened = Object.keys(initial).filter(
    (id) => id !== openChannelId && !directIds.includes(id),
  );
  return (
    <UnreadCountsContext.Provider value={value}>
      {listened.map((channelId) => (
        <ChannelListener
          key={channelId}
          channelId={channelId}
          onEvent={onEvent}
          onJoined={refresh}
        />
      ))}
      {children}
    </UnreadCountsContext.Provider>
  );
}

/** `message.created` on one listed channel's topic (ADR-0008: counts update from events). */
function ChannelListener({
  channelId,
  onEvent,
  onJoined,
}: {
  channelId: string;
  onEvent: (event: UnreadEvent) => void;
  onJoined: () => void;
}) {
  const joinedBefore = useRef(false);
  useChannelCreated(
    channelId,
    (event: MessageCreated) => onEvent({ ...event, channelId }),
    () => {
      // A rejoin after a drop may have missed messages: re-read the counts (NFR-Reconnect).
      if (joinedBefore.current) onJoined();
      joinedBefore.current = true;
    },
  );
  return null;
}
