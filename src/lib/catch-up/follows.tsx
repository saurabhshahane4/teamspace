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
import { parseThreadChanged } from "@/lib/contracts/catch-up";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";
import { markMessageUnread, setThreadFollow } from "./write";

// AC-88, AC-90 · what a message row and the thread panel need for "Follow thread" and "Mark
// unread" (docs/plans/slice-18.md §3.3). The channel screen wraps its list and panel in this
// provider; the rows' actions read it. The followed ids of the open conversation are read under RLS
// (`thread_follow`, the person's own rows), and again on `thread.changed`, a rejoin, or a change
// made here. Outside a provider, rows show neither action. These actions move into Slice 16's
// More menu (AC-80) when that lands.

export interface ThreadFollows {
  /** Top-level messages of this conversation the person follows. */
  followed: ReadonlySet<string>;
  /** Only members have a read position to move (AC-88). */
  canMarkUnread: boolean;
  setFollowing: (threadId: string, following: boolean) => Promise<boolean>;
  markUnread: (messageId: string) => Promise<boolean>;
}

const ThreadFollowsContext = createContext<ThreadFollows | null>(null);

export function useThreadFollows() {
  return useContext(ThreadFollowsContext);
}

export function ThreadFollowsProvider({
  channelId,
  readable,
  isMember,
  onMarkedUnread,
  children,
}: {
  channelId: string;
  /** The viewer can read this conversation (a member, or previewing a public channel). */
  readable: boolean;
  isMember: boolean;
  /** The read position moved back here: the screen moves its "new messages" line (AC-27). */
  onMarkedUnread: (lastReadSeq: number) => void;
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const [followed, setFollowed] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    if (!readable) return;
    const request = ++latest.current;
    const { data, error } = await supabase
      .from("thread_follow")
      .select("message_id")
      .eq("channel_id", channelId)
      .eq("following", true);
    if (error || request !== latest.current) return;
    setFollowed(new Set((data ?? []).map((row) => row.message_id)));
  }, [supabase, channelId, readable]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useUserEvents((event, payload) => {
    if (event === "thread.changed" && parseThreadChanged(payload)) void refresh();
  }, refresh);

  const setFollowing = useCallback(
    async (threadId: string, following: boolean) => {
      // Shown at once; read back from the server either way.
      setFollowed((current) => {
        const next = new Set(current);
        if (following) next.add(threadId);
        else next.delete(threadId);
        return next;
      });
      const ok = await setThreadFollow(threadId, following);
      await refresh();
      return ok;
    },
    [refresh],
  );

  const markUnread = useCallback(
    async (messageId: string) => {
      const result = await markMessageUnread(messageId);
      if (!result) return false;
      if (result.channelId === channelId) onMarkedUnread(result.lastReadSeq);
      return true;
    },
    [channelId, onMarkedUnread],
  );

  const value = useMemo(
    () => ({ followed, canMarkUnread: isMember, setFollowing, markUnread }),
    [followed, isMember, setFollowing, markUnread],
  );
  return <ThreadFollowsContext.Provider value={value}>{children}</ThreadFollowsContext.Provider>;
}
