import { redirect } from "next/navigation";
import { InviteDialog, type PendingInvitation } from "@/components/invite/invite-dialog";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { createClient } from "@/lib/supabase/server";
import { ProfileMenu } from "@/components/workspace/profile-menu";

// SCR-12 · Invite people (AC-28, AC-29, AC-30), a modal over the SCR-02 frame, admins only
// (PRD §2.2, J-14 X5): anyone else goes back to the workspace. The channel picker offers the
// channels the admin can read (AC-07), and the pending list is a direct read of `invitation`
// under RLS, never its token_hash (data-model §6). A pending invitation past expires_at reads as
// expired (docs/plans/slice-4.md §2 notes).

/** Whether a pending invitation has passed its expiry, at the time the page renders. */
function hasExpired(expiresAt: string) {
  return new Date(expiresAt).getTime() <= Date.now();
}

export default async function InvitePage({ params }: PageProps<"/w/[workspaceId]/invite">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  const { data: member } = await supabase
    .from("workspace_member")
    .select("role, workspace(name)")
    .eq("workspace_id", workspaceId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!member) redirect("/");
  if (member.role !== "admin") redirect(`/w/${workspaceId}`);

  const [sidebar, channels, invitations] = await Promise.all([
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    supabase
      .from("channel")
      .select("id, name, visibility")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("invitation")
      .select("id, email, role, expires_at, created_at, invitation_channel(channel_id)")
      .eq("workspace_id", workspaceId)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
  ]);

  const readable = channels.data ?? [];
  const names = new Map(readable.map((c) => [c.id, c.name]));
  const pending: PendingInvitation[] = (invitations.data ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role === "guest" ? "guest" : "member",
    expiresAt: i.expires_at,
    expired: hasExpired(i.expires_at),
    channels: i.invitation_channel.map((ic) => names.get(ic.channel_id) ?? null),
  }));

  const workspaceName = member.workspace?.name ?? "";
  const nav = {
    workspaceId,
    workspaceName,
    channels: (sidebar.data ?? []).map(({ id, name, visibility, mention_count, unread_count }) => ({
      id,
      name,
      visibility,
      mentionCount: mention_count,
      unreadCount: unread_count,
    })),
    activeChannelId: null,
    browseActive: false,
    canBrowse: true,
    canInvite: true,
    inviteActive: true,
  };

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
        <InviteDialog workspaceId={workspaceId} channels={readable} pending={pending} />
      </main>
    </div>
  );
}
