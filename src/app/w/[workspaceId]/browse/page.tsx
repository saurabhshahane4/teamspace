import { redirect } from "next/navigation";
import { BrowseChannels } from "@/components/browse/browse-channels";
import { ChannelNotFound } from "@/components/channel/not-found";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { RealtimeProvider } from "@/lib/realtime/provider";
import { createClient } from "@/lib/supabase/server";
import { ProfileMenu } from "@/components/workspace/profile-menu";

// SCR-02 frame with SCR-13 · Browse channels in the main area (AC-06). Members and admins only:
// a guest, or someone outside the workspace, gets the AC-37 not-found state instead.
export default async function BrowsePage({ params }: PageProps<"/w/[workspaceId]/browse">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  const [role, sidebar] = await Promise.all([
    supabase
      .from("workspace_member")
      .select("role, workspace(name)")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.rpc("sidebar_state", { ws: workspaceId }),
  ]);
  const workspaceName = role.data?.workspace?.name ?? "";
  const canBrowse = role.data?.role === "member" || role.data?.role === "admin";
  const channels = (sidebar.data ?? []).map(
    ({ id, name, visibility, mention_count, unread_count }) => ({
      mentionCount: mention_count,
      unreadCount: unread_count,
      id,
      name,
      visibility,
    }),
  );
  const canInvite = role.data?.role === "admin";
  const nav = { workspaceId, workspaceName, channels, activeChannelId: null, canBrowse, canInvite };

  return (
    <div className="flex min-h-0 flex-1">
      <ChannelSidebar {...nav} />
      <main className="flex min-w-0 flex-1 flex-col">
        <NarrowChannelMenu {...nav} />
        <header className="flex h-header items-center justify-end gap-300 border-b border-line px-400">
          <div className="tablet:hidden">
            <ProfileMenu />
          </div>
        </header>
        {canBrowse ? (
          <RealtimeProvider>
            <BrowseChannels workspaceId={workspaceId} viewerId={userId} />
          </RealtimeProvider>
        ) : (
          <ChannelNotFound />
        )}
      </main>
    </div>
  );
}
