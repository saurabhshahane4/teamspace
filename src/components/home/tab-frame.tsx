import type { ReactNode } from "react";
import { ChannelNotFound } from "@/components/channel/not-found";
import { ChannelSidebar } from "@/components/sidebar/channel-sidebar";
import { LiveCounts, readSidebarFrame } from "@/components/unreads/live-counts";
import type { createClient } from "@/lib/supabase/server";

type Frame = Awaited<ReturnType<typeof readSidebarFrame>>;

/**
 * AC-110 (ADR-0029, TL-15) · the frame of a phone tab page (Home, DMs, You): the sidebar's counts
 * live (LiveCounts, so the rows and the tab bar's DMs count follow new messages), the fixed sidebar
 * from `desktop` (the drawer at tablet width), and the page beside it. Below `tablet` the page
 * fills the screen above the tab bar. Someone who isn't a member here gets "not found".
 */
export async function TabFrame({
  supabase,
  workspaceId,
  userId,
  activityActive = false,
  children,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  workspaceId: string;
  userId: string;
  /** Marks the sidebar's Activity entry as the current page (SCR-11). */
  activityActive?: boolean;
  children: (frame: Frame) => ReactNode | Promise<ReactNode>;
}) {
  const frame = await readSidebarFrame(supabase, workspaceId, userId);
  const page = frame.role ? await children(frame) : null;
  return (
    <LiveCounts workspaceId={workspaceId} userId={userId} channels={frame.channels} dms={frame.dms}>
      <div className="flex min-h-0 flex-1">
        <ChannelSidebar {...frame.nav} activityActive={activityActive} />
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {frame.role ? (
            page
          ) : (
            <main className="flex flex-1 flex-col">
              <ChannelNotFound />
            </main>
          )}
        </div>
      </div>
    </LiveCounts>
  );
}
