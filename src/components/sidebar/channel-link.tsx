"use client";

import { BellOff, Hash, Lock, Pencil, User, Users } from "lucide-react";
import Link from "next/link";
import type { ChannelKind, ChannelVisibility } from "@/lib/contracts/channels";
import { draftKey } from "@/lib/drafts/store";
import { useHasDraft } from "@/lib/drafts/use-draft";
import { MentionBadge } from "@/lib/mentions/counts";
import { useMutes } from "@/lib/notifications/mutes";
import { useShortcuts } from "@/lib/shortcuts/provider";
import { formatUnread } from "@/lib/unreads";
import { useUnreadCounts } from "@/lib/unreads/counts";

/**
 * handoff §2 ChannelListItem: read, or unread (bold name and the unread count, "99+" above 99;
 * AC-26), with the mention badge (AC-23). Live inside an UnreadCountsProvider; elsewhere it shows
 * the server's count. A pencil marks a channel with unsent text in its composer or a thread (AC-62).
 */
export function ChannelLink({
  href,
  name,
  visibility,
  kind = "channel",
  channelId,
  active,
  unreadCount,
  mentionCount,
}: {
  href: string;
  name: string;
  visibility: ChannelVisibility;
  /** A direct message shows the people's names with a person or people icon (SCR-02). */
  kind?: ChannelKind;
  channelId: string;
  active: boolean;
  unreadCount: number;
  mentionCount: number;
}) {
  const live = useUnreadCounts();
  // AC-53: a muted channel or conversation isn't bold and shows no unread count; its mention
  // badge stays.
  const muted = useMutes()?.isMuted(channelId) ?? false;
  const unread = muted ? 0 : live ? (live.counts[channelId]?.count ?? unreadCount) : unreadCount;
  const Icon =
    kind === "dm" ? User : kind === "group_dm" ? Users : visibility === "private" ? Lock : Hash;
  // AC-62: the draft store is per user and workspace; without a workspace page there are no marks.
  const scope = useShortcuts();
  const draft = useHasDraft(scope ? draftKey(scope.userId, scope.workspaceId, channelId) : "-");
  return (
    <Link
      href={href}
      data-sidebar-item
      aria-current={active ? "page" : undefined}
      data-unread={unread > 0 || undefined}
      data-muted={muted || undefined}
      className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
    >
      <Icon aria-hidden size={14} className="shrink-0" />
      <span data-channel-name className={`truncate ${unread > 0 ? "body-strong" : ""}`}>
        {name}
      </span>
      {kind === "channel" && visibility === "private" && <span className="sr-only">(private)</span>}
      {kind === "group_dm" && <span className="sr-only">(group)</span>}
      {muted && (
        <span className="shrink-0 text-ink-muted">
          <BellOff aria-hidden size={12} />
          <span className="sr-only">(muted)</span>
        </span>
      )}
      {draft && (
        <span data-draft className="shrink-0 text-ink-muted">
          <Pencil aria-hidden size={12} />
          <span className="sr-only">(draft)</span>
        </span>
      )}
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
