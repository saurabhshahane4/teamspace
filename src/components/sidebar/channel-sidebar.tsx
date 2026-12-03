import { Bookmark, Compass, Search, UserPlus } from "lucide-react";
import Link from "next/link";
import { cache } from "react";
import type { ChannelVisibility } from "@/lib/contracts/channels";
import { ActivityLink } from "./activity-link";
import { ThreadsLink } from "./threads-link";
import { UnreadsLink } from "./unreads-link";
import { NewMessageButton } from "@/components/dm/new-message";
import type { SidebarItem } from "@/lib/sidebar/arrange";
import { readPersonalSidebar } from "@/lib/sidebar/personal";
import type { SidebarDm } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";
import { CreateChannelButton } from "./create-channel-button";
import { SidebarSections } from "./sidebar-sections";
import { SidebarDrawer } from "@/components/workspace/sidebar-drawer";

/** The person's sidebar arrangement (Slice 17), once per request for both copies of the sidebar. */
const personalSidebar = cache(async (workspaceId: string) =>
  readPersonalSidebar(await createClient(), workspaceId),
);
import { ScheduledLink } from "./scheduled-link";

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
  /**
   * The links above the sections (Activity, Unreads, Threads, Saved, Scheduled, Search). The phone
   * Home tab leaves them out: its tiles, the tab bar and You reach them (AC-111).
   */
  entries?: boolean;
}

/**
 * SCR-02 sidebar, Slice 1 version (AC-12): every channel the caller belongs to, from
 * `sidebar_state` under RLS, so private channels they aren't in never appear (AC-07). "+" opens
 * SCR-07 and "Browse channels" SCR-13, for members and admins only (AC-05, AC-06). The mention
 * badge (AC-23) is live inside a MentionCountsProvider, the unread count and bold name (AC-26)
 * inside an UnreadCountsProvider. "Invite people" opens SCR-12, admins only (AC-28). The page re-reads the list on
 * `membership.changed` (router refresh).
 */
export async function ChannelList({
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
  entries = true,
}: ChannelSidebarProps) {
  // Slice 17: the person's stars, sections and collapsed state, read once per request for both
  // copies of the sidebar, as the person (RLS: their own rows, readable conversations only).
  const personal = await personalSidebar(workspaceId);
  const channelItems: SidebarItem[] = channels.map((channel) => ({
    id: channel.id,
    kind: "channel",
    name: channel.name,
    visibility: channel.visibility,
    unreadCount: channel.unreadCount ?? 0,
    mentionCount: channel.mentionCount ?? 0,
  }));
  const dmItems: SidebarItem[] = dms.map((dm) => ({
    id: dm.id,
    kind: dm.kind,
    name: dm.title,
    visibility: "private",
    unreadCount: dm.unreadCount,
    mentionCount: dm.mentionCount,
  }));
  return (
    <>
      <nav aria-label="Channels" className="flex flex-col gap-100 p-300">
        {entries && (
          <SidebarEntries
            workspaceId={workspaceId}
            activityActive={activityActive}
            savedActive={savedActive}
            searchActive={searchActive}
          />
        )}
        {/* Slice 17 (AC-83 to AC-85): Starred, the person's own sections, then Channels. */}
        <SidebarSections
          workspaceId={workspaceId}
          part="channels"
          channels={channelItems}
          dms={dmItems}
          initial={personal}
          activeChannelId={activeChannelId}
          headingAction={
            canBrowse ? <CreateChannelButton workspaceId={workspaceId} variant="icon" /> : undefined
          }
          emptyText="You're not in any channels yet."
        />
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
        <SidebarSections
          workspaceId={workspaceId}
          part="dms"
          channels={channelItems}
          dms={dmItems}
          initial={personal}
          activeChannelId={activeChannelId}
          headingAction={<NewMessageButton workspaceId={workspaceId} />}
          emptyText="No direct messages yet"
        />
      </nav>
    </>
  );
}

/** The links above the sections: Activity, Unreads, Threads, Saved, Scheduled and Search. */
function SidebarEntries({
  workspaceId,
  activityActive,
  savedActive,
  searchActive,
}: {
  workspaceId: string;
  activityActive: boolean;
  savedActive: boolean;
  searchActive: boolean;
}) {
  return (
    <>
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
      <ScheduledLink workspaceId={workspaceId} />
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
    </>
  );
}

/**
 * The frame's sidebar (SCR-02): fixed from `desktop` up; below it the same list sits in the sidebar
 * drawer (AC-103, AC-104, SCR-22), opened from the menu button in the app bar or the top bar. The
 * drawer is a closed <dialog> until then, so only one copy is ever on screen.
 */
export function ChannelSidebar(props: ChannelSidebarProps) {
  return (
    <>
      <aside className="hidden w-sidebar shrink-0 overflow-y-auto bg-sidebar desktop:block">
        <ChannelList {...props} />
      </aside>
      <SidebarDrawer>
        <ChannelList {...props} />
      </SidebarDrawer>
    </>
  );
}
