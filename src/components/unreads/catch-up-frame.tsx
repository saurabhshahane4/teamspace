import type { ReactNode } from "react";
import { ChannelNotFound } from "@/components/channel/not-found";
import { ChannelSidebar } from "@/components/sidebar/channel-sidebar";
import type { createClient } from "@/lib/supabase/server";
import { LiveCounts, readSidebarFrame } from "./live-counts";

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
  const { role, channels, dms, nav } = await readSidebarFrame(supabase, workspaceId, userId);
  return (
    <LiveCounts workspaceId={workspaceId} userId={userId} channels={channels} dms={dms}>
      <div className="flex min-h-0 flex-1">
        <ChannelSidebar {...nav} />
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="hidden h-header items-center justify-end gap-300 border-b border-ink-muted px-400 tablet:flex" />
          {role ? children(true) : <ChannelNotFound />}
        </main>
      </div>
    </LiveCounts>
  );
}
