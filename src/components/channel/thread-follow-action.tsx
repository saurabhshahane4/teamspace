"use client";

import { Bell, BellOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useThreadFollows } from "@/lib/catch-up/follows";
import { markThreadRead } from "@/lib/catch-up/write";
import type { Row } from "@/lib/messages/apply";

// AC-90 · "Follow thread" / "Unfollow thread". On a message it is an item of the More menu
// (`MESSAGE_MENU_ITEMS`, AC-80), shown by `canFollowRow`; in the thread panel it is a button in the
// header, and opening the panel marks the thread read (AC-87). Only inside a ThreadFollowsProvider.

/** Whether a row offers the action: a settled top-level message that has a thread or is followed. */
export function canFollowRow(row: Row, followed: ReadonlySet<string>): boolean {
  if (row.status !== undefined || row.parentId !== null || row.kind === "system") return false;
  return row.replyCount > 0 || followed.has(row.id);
}

/**
 * The thread panel's Follow / Following button (SCR-05, SCR-20). Opening the panel, and each new
 * reply read in it (`version`), marks the thread read for a follower (AC-87); the server ignores it
 * for anyone else.
 */
export function ThreadPanelFollow({ threadId, version }: { threadId: string; version: number }) {
  const follows = useThreadFollows();
  const [busy, setBusy] = useState(false);
  const following = follows?.followed.has(threadId) ?? false;

  useEffect(() => {
    if (document.visibilityState !== "visible") return;
    void markThreadRead(threadId);
  }, [threadId, version, following]);

  if (!follows) return null;
  return (
    <button
      type="button"
      aria-pressed={following}
      data-thread-follow={following ? "following" : "not-following"}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await follows.setFollowing(threadId, !following);
        setBusy(false);
      }}
      className="flex h-control shrink-0 items-center gap-100 rounded-md border border-ink-muted px-200 small text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
    >
      {following ? <BellOff aria-hidden size={14} /> : <Bell aria-hidden size={14} />}
      {following ? "Unfollow" : "Follow"}
    </button>
  );
}
