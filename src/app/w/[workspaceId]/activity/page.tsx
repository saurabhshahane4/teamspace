import { redirect } from "next/navigation";
import { ActivityScreen } from "@/components/activity/activity-screen";
import { ChannelNotFound } from "@/components/channel/not-found";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { readActivity, type ActivityPage } from "@/lib/activity/read";
import { readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-11 · Activity (AC-51; docs/plans/slice-11.md, docs/screens.md SCR-11). The
// first page is read here, on the server, as the signed-in person: `activity_feed` runs under their
// row-level security, so only what they can still read is listed. Live updates and "Show more" read
// in the browser the same way. There is no endpoint for reading.
export default async function ActivityPageRoute({
  params,
}: PageProps<"/w/[workspaceId]/activity">) {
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
    activityActive: true,
    canBrowse: role.data?.role === "member" || role.data?.role === "admin",
    canInvite: role.data?.role === "admin",
  };

  let initial: ActivityPage | null = null;
  let failed = false;
  if (role.data) {
    try {
      initial = await readActivity(supabase, workspaceId);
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
          <ActivityScreen workspaceId={workspaceId} initial={initial} initialFailed={failed} />
        ) : (
          <ChannelNotFound />
        )}
      </main>
    </div>
  );
}
