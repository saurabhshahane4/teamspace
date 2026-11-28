"use client";

import { Hash, Lock } from "lucide-react";
import Link from "next/link";
import type { ChannelVisibility } from "@/lib/contracts/channels";
import { MentionBadge } from "@/lib/mentions/counts";
import { formatUnread } from "@/lib/unreads";
import { useUnreadCounts } from "@/lib/unreads/counts";

/**
 * handoff §2 ChannelListItem: read, or unread (bold name and the unread count, "99+" above 99;
 * AC-26), with the mention badge (AC-23). Live inside an UnreadCountsProvider; elsewhere it shows
 * the server's count.
 */
export function ChannelLink({
  href,
  name,
  visibility,
  channelId,
  active,
  unreadCount,
  mentionCount,
}: {
  href: string;
  name: string;
  visibility: ChannelVisibility;
  channelId: string;
  active: boolean;
  unreadCount: number;
  mentionCount: number;
}) {
  const live = useUnreadCounts();
  const unread = live ? (live.counts[channelId]?.count ?? unreadCount) : unreadCount;
  const Icon = visibility === "private" ? Lock : Hash;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      data-unread={unread > 0 || undefined}
      className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
    >
      <Icon aria-hidden size={14} className="shrink-0" />
      <span data-channel-name className={`truncate ${unread > 0 ? "body-strong" : ""}`}>
        {name}
      </span>
      {visibility === "private" && <span className="sr-only">(private)</span>}
      {unread > 0 && (
        <span
          data-unread-badge
          className="ml-auto shrink-0 rounded-pill bg-badge-bg px-150 small text-badge-text"
        >
          {formatUnread(unread)}
          <span className="sr-only"> unread</span>
        </span>
      )}
      <MentionBadge channelId={channelId} initial={mentionCount} />
    </Link>
  );
}
