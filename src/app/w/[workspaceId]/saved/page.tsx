import { redirect } from "next/navigation";
import { ChannelNotFound } from "@/components/channel/not-found";
import { SavedScreen } from "@/components/saved/saved-screen";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { readSaved, type SavedPage } from "@/lib/saved/read";
import { readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-16 · Saved items (AC-61; docs/plans/slice-13.md Q-S13-20). The first page is
// read here, on the server, as the signed-in person: `saved_message` is private to its owner and
// hides what they can no longer read. Live updates and "Show more" read in the browser the same
// way. There is no endpoint for reading.
export default async function SavedPageRoute({ params }: PageProps<"/w/[workspaceId]/saved">) {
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
    savedActive: true,
    canBrowse: role.data?.role === "member" || role.data?.role === "admin",
    canInvite: role.data?.role === "admin",
  };

  let initial: SavedPage | null = null;
  let failed = false;
  if (role.data) {
    try {
      initial = await readSaved(supabase, workspaceId, auth.user.id);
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
          <SavedScreen
            workspaceId={workspaceId}
            viewerId={auth.user.id}
            initial={initial}
            initialFailed={failed}
          />
        ) : (
          <ChannelNotFound />
        )}
      </main>
    </div>
  );
}
