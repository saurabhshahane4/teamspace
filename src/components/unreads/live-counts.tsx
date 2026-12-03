import type { ReactNode } from "react";
import type { SidebarChannel } from "@/components/sidebar/channel-sidebar";
import { HomeUnreadReporter } from "@/components/workspace/rail-marks";
import { MentionCountsProvider } from "@/lib/mentions/counts";
import { countMaps, readDms, type SidebarDm } from "@/lib/sidebar/read";
import type { createClient } from "@/lib/supabase/server";
import { UnreadCountsProvider } from "@/lib/unreads/counts";
import { SidebarEvents } from "./sidebar-events";

type Server = Awaited<ReturnType<typeof createClient>>;

/**
 * What a page with the frame's sidebar reads, as the person (RLS): their role, their channels
 * (`sidebar_state`) and their direct messages (`dm_state`), and the sidebar's props.
 */
export async function readSidebarFrame(supabase: Server, workspaceId: string, userId: string) {
  const [role, sidebar, dms] = await Promise.all([
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    readDms(supabase, workspaceId),
  ]);
  const channels: SidebarChannel[] = (sidebar.data ?? []).map(
    ({ id, name, visibility, mention_count, unread_count }) => ({
      mentionCount: mention_count,
      unreadCount: unread_count,
      id,
      name,
      visibility,
    }),
  );
  const member = role.data?.role ?? null;
  return {
    role: member,
    channels,
    dms,
    nav: {
      workspaceId,
      channels,
      dms,
      activeChannelId: null,
      browseActive: false,
      canBrowse: member === "member" || member === "admin",
      canInvite: member === "admin",
    },
  };
}

/**
 * The sidebar's unread and mention counts, live on a page that isn't a conversation (the same
 * providers as the conversation page, with the person's own events passed on by SidebarEvents).
 * Slice 18 (AC-86) for Unreads and Threads; Slice 22 (AC-110, TL-10) for the phone tabs, so their
 * rows and the tab bar's DMs count are live too. Events carry ids only; counts re-read under RLS.
 */
export function LiveCounts({
  workspaceId,
  userId,
  channels,
  dms,
  children,
}: {
  workspaceId: string;
  userId: string;
  channels: readonly SidebarChannel[];
  dms: readonly SidebarDm[];
  children: ReactNode;
}) {
  const { unread, mention } = countMaps(channels, dms);
  return (
    <MentionCountsProvider workspaceId={workspaceId} initial={mention}>
      <UnreadCountsProvider
        workspaceId={workspaceId}
        viewerId={userId}
        openChannelId={null}
        initial={unread}
        directIds={dms.map((dm) => dm.id)}
      >
        <SidebarEvents />
        {/* AC-82: the rail's Home mark follows these live counts too (Slice 16). */}
        <HomeUnreadReporter />
        {children}
      </UnreadCountsProvider>
    </MentionCountsProvider>
  );
}
