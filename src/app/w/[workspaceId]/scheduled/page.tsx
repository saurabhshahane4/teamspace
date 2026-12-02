import { redirect } from "next/navigation";
import { ChannelNotFound } from "@/components/channel/not-found";
import { ScheduledScreen } from "@/components/scheduled/scheduled-screen";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";
import { readScheduled, type ScheduledView } from "@/lib/timers/read";

// SCR-02 frame with SCR-21 · Scheduled (AC-93, AC-94; docs/plans/slice-19.md, docs/screens.md
// SCR-21). The list is read here, on the server, as the signed-in person: their own scheduled
// messages and reminders only (RLS). Changes go through /api; live updates re-read in the browser.
export default async function ScheduledPageRoute({
  params,
}: PageProps<"/w/[workspaceId]/scheduled">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  const [role, sidebar, dms] = await Promise.all([
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", auth.user.id)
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
  const nav = {
    workspaceId,
    channels,
    dms,
    activeChannelId: null,
    browseActive: false,
    canBrowse: role.data?.role === "member" || role.data?.role === "admin",
    canInvite: role.data?.role === "admin",
  };

  let initial: ScheduledView | null = null;
  let failed = false;
  if (role.data) {
    try {
      initial = await readScheduled(supabase, workspaceId);
    } catch {
      failed = true;
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <ChannelSidebar {...nav} />
      <main className="flex min-w-0 flex-1 flex-col">
        <NarrowChannelMenu {...nav} />
        <header className="flex h-header items-center justify-end gap-300 border-b border-ink-muted px-400">
          <ProfileMenu />
        </header>
        {role.data ? (
          <ScheduledScreen workspaceId={workspaceId} initial={initial} initialFailed={failed} />
        ) : (
          <ChannelNotFound />
        )}
      </main>
    </div>
  );
}
