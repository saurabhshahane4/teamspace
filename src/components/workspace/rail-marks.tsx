"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useActivityCounts } from "@/lib/activity/counts";
import { useMentionCounts } from "@/lib/mentions/counts";
import { useMutes } from "@/lib/notifications/mutes";
import { useUnreadCounts } from "@/lib/unreads/counts";
import { useThreadsMark, useUnreadsMark } from "@/components/sidebar/unreads-link";
import { dmTabCount } from "@/lib/sidebar/dms-tab";
import { homeUnread } from "./home-unread";
import { menuButtonMark } from "./menu-button-mark";
import type { RailMark, RailMarks } from "./rail-entries";

// AC-82 · the rail's unread marks. Activity comes from the layout's ActivityCountProvider (live on
// every page). Home starts from the server's `sidebar_state` and `dm_state` (read in the layout as
// the person, RLS) and follows the live sidebar counts while a page that has them (a conversation)
// is open, through HomeUnreadReporter; other pages keep the last value (Q-S16-5). Slice 21 (AC-103):
// the narrow menu button's mark comes the same way, leaving out the open conversation. Slice 22
// (AC-110, TL-10): so does the phone tab bar's DMs count.

interface RailMarksState {
  homeUnread: boolean;
  setHomeUnread: (value: boolean) => void;
  menuMark: RailMark;
  setMenuMark: Dispatch<SetStateAction<RailMark>>;
  /** AC-110: the DMs tab's count, and which conversations are direct messages. */
  dmCount: number;
  setDmCount: (value: number) => void;
  dmIds: readonly string[];
}

const RailMarksContext = createContext<RailMarksState | null>(null);

export function RailMarksProvider({
  initialHomeUnread,
  initialMenuMark = null,
  initialDmCount = 0,
  dmIds = [],
  children,
}: {
  initialHomeUnread: boolean;
  initialMenuMark?: RailMark;
  initialDmCount?: number;
  dmIds?: readonly string[];
  children: ReactNode;
}) {
  const [home, setHome] = useState(initialHomeUnread);
  const [menuMark, setMenuMark] = useState<RailMark>(initialMenuMark);
  const [dmCount, setDmCount] = useState(initialDmCount);
  // A new conversation (a refresh re-reads the layout) brings a new list; compare by content.
  const dmKey = dmIds.join(",");
  const stableDmIds = useMemo(() => (dmKey ? dmKey.split(",") : []), [dmKey]);
  const value = useMemo(
    () => ({
      homeUnread: home,
      setHomeUnread: setHome,
      menuMark,
      setMenuMark,
      dmCount,
      setDmCount,
      dmIds: stableDmIds,
    }),
    [home, menuMark, dmCount, stableDmIds],
  );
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

/** AC-110 (TL-10): the phone tab bar's DMs count. */
export function useDmTabCount(): number {
  return useContext(RailMarksContext)?.dmCount ?? 0;
}

/** AC-103: the narrow menu button's mark (unread elsewhere: a dot; mentions elsewhere: a count). */
export function useMenuMark(): RailMark {
  return useContext(RailMarksContext)?.menuMark ?? null;
}

/**
 * Rendered inside a page's Unread and Mention count providers: passes Home's mark up to the rail,
 * and (AC-103) the menu button's mark, leaving out `openId`, the conversation on screen.
 */
export function HomeUnreadReporter({ openId = null }: { openId?: string | null }) {
  const state = useContext(RailMarksContext);
  const unread = useUnreadCounts();
  const mentions = useMentionCounts();
  const mutes = useMutes();
  const setHomeUnread = state?.setHomeUnread;
  const setMenuMark = state?.setMenuMark;
  const setDmCount = state?.setDmCount;
  const dmIds = state?.dmIds;
  const counts = unread?.counts;
  const mentionCounts = mentions?.counts;
  useEffect(() => {
    if (!setHomeUnread || !counts) return;
    const plain = Object.fromEntries(Object.entries(counts).map(([id, c]) => [id, c.count]));
    const muted = { has: (id: string) => mutes?.isMuted(id) ?? false };
    setHomeUnread(homeUnread(plain, mentionCounts ?? {}, muted));
    const next = menuButtonMark(plain, mentionCounts ?? {}, muted, openId);
    // Only a real change re-renders the frame.
    setMenuMark?.((current: RailMark) =>
      JSON.stringify(current) === JSON.stringify(next) ? current : next,
    );
    if (dmIds) setDmCount?.(dmTabCount(plain, mentionCounts ?? {}, muted, dmIds));
  }, [setHomeUnread, setMenuMark, setDmCount, dmIds, counts, mentionCounts, mutes, openId]);
  return null;
}
