import { Bookmark, Compass, Search, UserPlus } from "lucide-react";
import Link from "next/link";
import type { ChannelVisibility } from "@/lib/contracts/channels";
import { ActivityLink } from "./activity-link";
import { ThreadsLink } from "./threads-link";
import { UnreadsLink } from "./unreads-link";
import { ChannelLink } from "./channel-link";
import { NewMessageButton } from "@/components/dm/new-message";
import type { SidebarDm } from "@/lib/sidebar/read";
import { CreateChannelButton } from "./create-channel-button";

export interface SidebarChannel {
  id: string;
  name: string;
  visibility: ChannelVisibility;
  /** Unseen mentions of the viewer (`sidebar_state.mention_count`, AC-23). */
  mentionCount?: number;
  /** Others' unread top-level messages (`sidebar_state.unread_count`, AC-26). */
  unreadCount?: number;
}

interface ChannelSidebarProps {
  workspaceId: string;
  channels: SidebarChannel[];
  /** The caller's direct messages, newest activity first (`dm_state`; SCR-02 "Direct messages"). */
  dms?: SidebarDm[];
  /** null on pages that aren't a channel (Browse, the workspace home). */
  activeChannelId: string | null;
  /** Marks "Browse channels" as the current page; defaults to `activeChannelId === null`. */
  browseActive?: boolean;
  /** Members and admins create and browse channels; guests don't (AC-05, AC-06). */
  canBrowse: boolean;
  /** Admins invite people (SCR-12, PRD §2.2, J-14 X5). */
  canInvite?: boolean;
  /** Marks "Invite people" as the current page. */
  inviteActive?: boolean;
  /** Marks "Search" as the current page (SCR-08). */
  searchActive?: boolean;
  /** Marks "Activity" as the current page (SCR-11). */
  activityActive?: boolean;
  /** Marks "Saved" as the current page (SCR-16). */
  savedActive?: boolean;
}

/**
 * SCR-02 sidebar, Slice 1 version (AC-12): every channel the caller belongs to, from
 * `sidebar_state` under RLS, so private channels they aren't in never appear (AC-07). "+" opens
 * SCR-07 and "Browse channels" SCR-13, for members and admins only (AC-05, AC-06). The mention
 * badge (AC-23) is live inside a MentionCountsProvider, the unread count and bold name (AC-26)
 * inside an UnreadCountsProvider. "Invite people" opens SCR-12, admins only (AC-28). The page re-reads the list on
 * `membership.changed` (router refresh).
 */
export function ChannelList({
  workspaceId,
  channels,
  dms = [],
  activeChannelId,
  browseActive = activeChannelId === null,
  canBrowse,
  canInvite = false,
  inviteActive = false,
  searchActive = false,
  activityActive = false,
  savedActive = false,
}: ChannelSidebarProps) {
  return (
    <>
      <nav aria-label="Channels" className="flex flex-col gap-100 p-300">
        {/* Slice 11 (SCR-02, AC-51): everyone has an Activity view, guests too. */}
        <ActivityLink workspaceId={workspaceId} active={activityActive} />
        {/* Slice 18 (SCR-02, AC-89): Unreads and Threads, for everyone, guests too. */}
        <UnreadsLink workspaceId={workspaceId} />
        <ThreadsLink workspaceId={workspaceId} />
        {/* Slice 13 (SCR-02, AC-61): everyone has a private Saved list, guests too. */}
        <Link
          href={`/w/${workspaceId}/saved`}
          data-sidebar-item
          aria-current={savedActive ? "page" : undefined}
          className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
        >
          <Bookmark aria-hidden size={14} className="shrink-0" />
          Saved
        </Link>
        {/* Slice 10 (SCR-02, AC-48): everyone searches, guests too (they find only what they can read). */}
        <Link
          href={`/w/${workspaceId}/search`}
          data-sidebar-item
          aria-current={searchActive ? "page" : undefined}
          className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
        >
          <Search aria-hidden size={14} className="shrink-0" />
          Search
        </Link>
        <div className="flex items-center justify-between gap-100 px-200">
          <h2 className="small text-sidebar-text">Channels</h2>
          {canBrowse && <CreateChannelButton workspaceId={workspaceId} variant="icon" />}
        </div>
        {channels.length === 0 ? (
          <p className="small px-200 text-sidebar-text">You&apos;re not in any channels yet.</p>
        ) : (
          <ul className="flex flex-col">
            {channels.map((channel) => (
              <li key={channel.id}>
                <ChannelLink
                  href={`/w/${workspaceId}/c/${channel.id}`}
                  name={channel.name}
                  visibility={channel.visibility}
                  channelId={channel.id}
                  active={channel.id === activeChannelId}
                  unreadCount={channel.unreadCount ?? 0}
                  mentionCount={channel.mentionCount ?? 0}
                />
              </li>
            ))}
          </ul>
        )}
        {canBrowse && (
          <Link
            href={`/w/${workspaceId}/browse`}
            data-sidebar-item
            aria-current={browseActive ? "page" : undefined}
            className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
          >
            <Compass aria-hidden size={14} className="shrink-0" />
            Browse channels
          </Link>
        )}
        {canInvite && (
          <Link
            href={`/w/${workspaceId}/invite`}
            data-sidebar-item
            aria-current={inviteActive ? "page" : undefined}
            className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
          >
            <UserPlus aria-hidden size={14} className="shrink-0" />
            Invite people
          </Link>
        )}
      </nav>
      {/* Slice 9 (SCR-02, AC-45): the caller's direct messages, with the same unread and mention
          counts as channels. Everyone has this section, guests included. */}
      <nav aria-label="Direct messages" className="flex flex-col gap-100 p-300 pt-0">
        <div className="flex items-center justify-between gap-100 px-200">
          <h2 className="small text-sidebar-text">Direct messages</h2>
          <NewMessageButton workspaceId={workspaceId} />
        </div>
        {dms.length === 0 ? (
          <p className="small px-200 text-sidebar-text">No direct messages yet</p>
        ) : (
          <ul className="flex flex-col">
            {dms.map((dm) => (
              <li key={dm.id}>
                <ChannelLink
                  href={`/w/${workspaceId}/c/${dm.id}`}
                  name={dm.title}
                  visibility="private"
                  kind={dm.kind}
                  channelId={dm.id}
                  active={dm.id === activeChannelId}
                  unreadCount={dm.unreadCount}
                  mentionCount={dm.mentionCount}
                />
              </li>
            ))}
          </ul>
        )}
      </nav>
    </>
  );
}

/**
 * The frame's sidebar: fixed at tablet width and up; behind a "Channels" disclosure on narrow
 * screens (handoff §4, responsive).
 */
export function ChannelSidebar(props: ChannelSidebarProps) {
  return (
    <aside className="hidden w-sidebar shrink-0 overflow-y-auto bg-sidebar tablet:block">
      <ChannelList {...props} />
    </aside>
  );
}

export function NarrowChannelMenu(props: ChannelSidebarProps) {
  return (
    <details className="bg-sidebar text-sidebar-text tablet:hidden">
      <summary className="cursor-pointer px-400 py-200 body-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus">
        Channels
      </summary>
      <ChannelList {...props} />
    </details>
  );
}
