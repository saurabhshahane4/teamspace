import { ChevronDown, Compass, UserPlus } from "lucide-react";
import Link from "next/link";
import type { ChannelVisibility } from "@/lib/contracts/channels";
import { ChannelLink } from "./channel-link";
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
  /** Shown in the sidebar header (decorative: there is no workspace switcher). */
  workspaceName: string;
  channels: SidebarChannel[];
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
}

/**
 * SCR-02 sidebar, Slice 1 version (AC-12): every channel the caller belongs to, from
 * `sidebar_state` under RLS, so private channels they aren't in never appear (AC-07). "Add channels" opens
 * SCR-07 and "Browse channels" SCR-13, for members and admins only (AC-05, AC-06). The mention
 * badge (AC-23) is live inside a MentionCountsProvider, the unread count and bold name (AC-26)
 * inside an UnreadCountsProvider. "Invite people" opens SCR-12, admins only (AC-28). The page re-reads the list on
 * `membership.changed` (router refresh).
 */
export function ChannelList({
  workspaceId,
  workspaceName,
  channels,
  activeChannelId,
  browseActive = activeChannelId === null,
  canBrowse,
  canInvite = false,
  inviteActive = false,
}: ChannelSidebarProps) {
  return (
    <nav aria-label="Channels" className="flex flex-col">
      <div className="flex h-header items-center gap-100 px-400">
        <span className="title truncate text-sidebar-strong">{workspaceName}</span>
        <ChevronDown aria-hidden size={14} className="shrink-0 text-sidebar-text" />
      </div>
      <div className="flex flex-col gap-100 p-300">
        {canBrowse && (
          <Link
            href={`/w/${workspaceId}/browse`}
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
            aria-current={inviteActive ? "page" : undefined}
            className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
          >
            <UserPlus aria-hidden size={14} className="shrink-0" />
            Invite people
          </Link>
        )}
        <div className="flex items-center gap-100 px-200">
          <ChevronDown aria-hidden size={14} className="shrink-0 text-sidebar-text" />
          <h2 className="small text-sidebar-text">Channels</h2>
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
        {canBrowse && <CreateChannelButton workspaceId={workspaceId} variant="row" />}
      </div>
    </nav>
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
