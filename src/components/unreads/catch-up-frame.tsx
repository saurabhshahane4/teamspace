import type { ReactNode } from "react";
import { ChannelNotFound } from "@/components/channel/not-found";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { MentionCountsProvider } from "@/lib/mentions/counts";
import { countMaps, readDms } from "@/lib/sidebar/read";
import type { createClient } from "@/lib/supabase/server";
import { UnreadCountsProvider } from "@/lib/unreads/counts";
import { HomeUnreadReporter } from "@/components/workspace/rail-marks";
import { SidebarEvents } from "./sidebar-events";

/**
 * SCR-02 frame for SCR-19 and SCR-20 (server component). Unlike the other list pages, the sidebar's
 * unread and mention counts are live here (the same providers as the conversation page, with the
 * person's own events passed on by SidebarEvents), so "Mark as read" clears them at once (AC-86).
 */
export async function CatchUpFrame({
  supabase,
  workspaceId,
  userId,
  children,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  workspaceId: string;
  userId: string;
  children: (member: boolean) => ReactNode;
}) {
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
  const channels = (sidebar.data ?? []).map(
    ({ id, name, visibility, mention_count, unread_count }) => ({
      mentionCount: mention_count,
      unreadCount: unread_count,
      id,
      name,
      visibility,
    }),
  );
  const { unread, mention } = countMaps(channels, dms);
  const nav = {
    workspaceId,
    channels,
    dms,
    activeChannelId: null,
    browseActive: false,
    canBrowse: role.data?.role === "member" || role.data?.role === "admin",
    canInvite: role.data?.role === "admin",
  };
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
        <div className="flex min-h-0 flex-1">
          <ChannelSidebar {...nav} />
          <main className="flex min-w-0 flex-1 flex-col">
            <NarrowChannelMenu {...nav} />
            <header className="flex h-header items-center justify-end gap-300 border-b border-ink-muted px-400">
              <ProfileMenu />
            </header>
            {role.data ? children(true) : <ChannelNotFound />}
          </main>
        </div>
      </UnreadCountsProvider>
    </MentionCountsProvider>
  );
}
