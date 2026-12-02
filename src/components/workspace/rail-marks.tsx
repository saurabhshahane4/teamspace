"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useActivityCounts } from "@/lib/activity/counts";
import { useMentionCounts } from "@/lib/mentions/counts";
import { useMutes } from "@/lib/notifications/mutes";
import { useUnreadCounts } from "@/lib/unreads/counts";
import { useThreadsMark, useUnreadsMark } from "@/components/sidebar/unreads-link";
import { homeUnread } from "./home-unread";
import type { RailMarks } from "./rail-entries";

// AC-82 · the rail's unread marks. Activity comes from the layout's ActivityCountProvider (live on
// every page). Home starts from the server's `sidebar_state` and `dm_state` (read in the layout as
// the person, RLS) and follows the live sidebar counts while a page that has them (a conversation)
// is open, through HomeUnreadReporter; other pages keep the last value (Q-S16-5).

interface RailMarksState {
  homeUnread: boolean;
  setHomeUnread: (value: boolean) => void;
}

const RailMarksContext = createContext<RailMarksState | null>(null);

export function RailMarksProvider({
  initialHomeUnread,
  children,
}: {
  initialHomeUnread: boolean;
  children: ReactNode;
}) {
  const [home, setHome] = useState(initialHomeUnread);
  const value = useMemo(() => ({ homeUnread: home, setHomeUnread: setHome }), [home]);
  return <RailMarksContext.Provider value={value}>{children}</RailMarksContext.Provider>;
}

export function useRailMarks(): RailMarks {
  const state = useContext(RailMarksContext);
  const activity = useActivityCounts();
  // Slice 18 (AC-89): the same marks as the sidebar's Unreads and Threads entries.
  const unreadsCount = useUnreadsMark();
  const threadsCount = useThreadsMark();
  return {
    homeUnread: state?.homeUnread ?? false,
    activityCount: activity?.count ?? 0,
    unreadsCount,
    threadsCount,
  };
}

/** Rendered inside a page's Unread and Mention count providers: passes Home's mark up to the rail. */
export function HomeUnreadReporter() {
  const state = useContext(RailMarksContext);
  const unread = useUnreadCounts();
  const mentions = useMentionCounts();
  const mutes = useMutes();
  const setHomeUnread = state?.setHomeUnread;
  const counts = unread?.counts;
  const mentionCounts = mentions?.counts;
  useEffect(() => {
    if (!setHomeUnread || !counts) return;
    const plain = Object.fromEntries(Object.entries(counts).map(([id, c]) => [id, c.count]));
    setHomeUnread(
      homeUnread(plain, mentionCounts ?? {}, {
        has: (id: string) => mutes?.isMuted(id) ?? false,
      }),
    );
  }, [setHomeUnread, counts, mentionCounts, mutes]);
  return null;
}
