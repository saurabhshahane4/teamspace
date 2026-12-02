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
import {
  parseActivityCreated,
  parseActivityRead,
  parseMuteChanged,
} from "@/lib/contracts/activity";
import { parseReminderFired, parseTimersChanged } from "@/lib/contracts/timers";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";
import { readUnreadCount } from "./read";

// AC-51 · the sidebar's Activity count, live on every workspace page. The first count comes from
// `activity_unread_count` on the server. Afterwards anything that may change it re-reads it under
// RLS: `mention.created`, `dm.message.created`, `activity.created`, `activity.read`,
// `read_state.updated`, `mute.changed` and `membership.changed` on the person's own topic, a
// mention batch seen in another tab (BroadcastChannel, as AC-23), a rejoin, and the tab becoming
// visible again. Events never carry text; the count is never computed from them (security rule 3).
// `version` rises with every such moment so the Activity screen re-reads its list too.

const TAB_CHANNEL = "teamspace:mentions";

interface ActivityCounts {
  count: number;
  /** Rises each time something may have changed the feed. */
  version: number;
  refresh: () => Promise<void>;
}

const ActivityCountsContext = createContext<ActivityCounts | null>(null);

/** null outside a workspace layout: the sidebar shows the server's count. */
export function useActivityCounts() {
  return useContext(ActivityCountsContext);
}

export function ActivityCountProvider({
  workspaceId,
  initial,
  children,
}: {
  workspaceId: string;
  initial: number;
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const [count, setCount] = useState(initial);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    // Slice 19 (AC-94): the count includes unread "Reminder" items.
    let next: number;
    try {
      next = await readUnreadCount(supabase, workspaceId);
    } catch {
      return;
    }
    if (request !== latest.current) return;
    setCount(next);
    setVersion((v) => v + 1);
  }, [supabase, workspaceId]);

  // Events often come in bursts (a message that mentions you in a conversation sends two): one read.
  const soon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void refresh(), 120);
  }, [refresh]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useUserEvents((event, payload) => {
    switch (event) {
      case "mention.created":
      case "dm.message.created":
      case "read_state.updated":
      case "membership.changed":
        soon();
        break;
      case "activity.created":
        if (parseActivityCreated(payload)) soon();
        break;
      case "activity.read":
        if (parseActivityRead(payload)) soon();
        break;
      case "mute.changed":
        if (parseMuteChanged(payload)) soon();
        break;
      // Slice 19 (AC-94): a reminder fired, or one was read in another tab.
      case "reminder.fired":
        if (parseReminderFired(payload)) soon();
        break;
      case "timers.changed":
        if (parseTimersChanged(payload)?.kind === "reminder") soon();
        break;
    }
  }, soon);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") soon();
    };
    document.addEventListener("visibilitychange", onVisible);
    let tabs: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      tabs = new BroadcastChannel(TAB_CHANNEL);
      tabs.onmessage = () => soon();
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      tabs?.close();
    };
  }, [soon]);

  const value = useMemo(() => ({ count, version, refresh }), [count, version, refresh]);
  return <ActivityCountsContext.Provider value={value}>{children}</ActivityCountsContext.Provider>;
}
