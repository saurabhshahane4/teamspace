import { Compass, UserPlus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { CreateChannelButton } from "@/components/sidebar/create-channel-button";
import { homeChannelHref } from "@/lib/navigation/return-to";
import { readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";
import { ProfileMenu } from "@/components/workspace/profile-menu";

// SCR-02 · Workspace home. Opens #general if the caller is in it, else their first channel by
// name; after leaving their last channel (AC-10) it shows the "Empty" state: "You're not in any
// channels yet" with "Browse channels" and "Create a channel" for members and admins. Guests get
// the text only (no Browse or Create, AC-05, AC-06). Admins also get "Invite people" (J-02 step 4,
// AC-39), which opens SCR-12 at /w/:id/invite (built in Slice 4 PR 6).
export default async function WorkspaceHomePage({ params }: PageProps<"/w/[workspaceId]">) {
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
  if (!role.data) redirect("/");

  const channels = (sidebar.data ?? [])
    .map(({ id, name, visibility, mention_count, unread_count }) => ({
      id,
      name,
      visibility,
      mentionCount: mention_count,
      unreadCount: unread_count,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // The same choice as Close and "Back to workspace" make without this page (AC-28).
  const next = homeChannelHref(workspaceId, channels);
  if (next !== `/w/${workspaceId}`) redirect(next);

  const canBrowse = role.data.role === "member" || role.data.role === "admin";
  const canInvite = role.data.role === "admin";
  const nav = {
    workspaceId,
    channels,
    dms,
    activeChannelId: null,
    browseActive: false,
    canBrowse,
    canInvite,
  };

  return (
    <div className="flex min-h-0 flex-1">
      <ChannelSidebar {...nav} />
      <main className="flex min-w-0 flex-1 flex-col">
        <NarrowChannelMenu {...nav} />
        <header className="flex h-header items-center justify-end gap-300 border-b border-ink-muted px-400">
          <ProfileMenu />
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-400 p-600 text-center">
          <h1 className="title">You&apos;re not in any channels yet</h1>
          {canBrowse && (
            <div className="flex flex-wrap justify-center gap-200">
              <Link
                href={`/w/${workspaceId}/browse`}
                className="flex h-control items-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                <Compass aria-hidden size={16} />
                Browse channels
              </Link>
              <CreateChannelButton workspaceId={workspaceId} variant="button" />
              {canInvite && (
                <Link
                  href={`/w/${workspaceId}/invite`}
                  className="flex h-control items-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  <UserPlus aria-hidden size={16} />
                  Invite people
                </Link>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
