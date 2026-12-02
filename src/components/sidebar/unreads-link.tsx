"use client";

import { Inbox, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatCount } from "@/lib/activity/href";
import { liveUnreadConversations } from "@/lib/catch-up/mark";
import { useCatchUpCounts } from "@/lib/catch-up/provider";
import { useMentionCounts } from "@/lib/mentions/counts";
import { useMutes } from "@/lib/notifications/mutes";
import { useUnreadCounts } from "@/lib/unreads/counts";

// AC-89 · the sidebar's Unreads and Threads entries, next to Activity (SCR-02, SCR-19, SCR-20).
// Each shows an unread mark: the number of conversations in Unreads, the number of followed threads
// with unread replies. The hooks are exported for the app rail (AC-82, Slice 16), which shows the
// same entries with the same marks.

const ITEM =
  "flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text";

/**
 * Conversations in Unreads. Where the page holds the sidebar's live counts (a conversation page),
 * they decide it at once, new channel messages included; elsewhere the layout's count, re-read on
 * the person's own events.
 */
export function useUnreadsMark(): number {
  const live = useUnreadCounts();
  const mentions = useMentionCounts();
  const mutes = useMutes();
  const catchUp = useCatchUpCounts();
  if (live && mentions)
    return liveUnreadConversations(
      live.counts,
      mentions.counts,
      (id) => mutes?.isMuted(id) ?? false,
    );
  return catchUp?.unreads ?? 0;
}

/** Followed threads with unread replies. */
export function useThreadsMark(): number {
  return useCatchUpCounts()?.threads ?? 0;
}

function Entry({
  href,
  label,
  count,
  icon: Icon,
  badge,
}: {
  href: string;
  label: string;
  count: number;
  icon: typeof Inbox;
  badge: string;
}) {
  const active = usePathname() === href;
  return (
    <Link href={href} data-sidebar-item aria-current={active ? "page" : undefined} className={ITEM}>
      <Icon aria-hidden size={14} className="shrink-0" />
      <span className={count > 0 ? "body-strong" : undefined}>{label}</span>
      {count > 0 && (
        <span
          {...{ [badge]: "" }}
          className="ml-auto shrink-0 rounded-pill bg-badge-bg px-150 small text-badge-text"
        >
          {formatCount(count)}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}

/** SCR-02 "Unreads" (AC-89): opens SCR-19. */
export function UnreadsLink({ workspaceId }: { workspaceId: string }) {
  return (
    <Entry
      href={`/w/${workspaceId}/unreads`}
      label="Unreads"
      count={useUnreadsMark()}
      icon={Inbox}
      badge="data-unreads-badge"
    />
  );
}

/** SCR-02 "Threads" (AC-89): opens SCR-20. */
export function ThreadsLink({ workspaceId }: { workspaceId: string }) {
  return (
    <Entry
      href={`/w/${workspaceId}/threads`}
      label="Threads"
      count={useThreadsMark()}
      icon={MessagesSquare}
      badge="data-threads-badge"
    />
  );
}
