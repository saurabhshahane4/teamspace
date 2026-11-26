import { redirect } from "next/navigation";
import { z } from "zod";
import { ChannelScreen } from "@/components/channel/channel-screen";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { readChannelView } from "@/lib/channels/view";
import type { ChannelView } from "@/lib/contracts/channels";
import { latestMessages } from "@/lib/messages/read";
import { RealtimeProvider } from "@/lib/realtime/provider";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-04 · Channel view (ADR-0011: first render on the server). ChannelView
// (channel_preview, ADR-0004 A12) decides the state first; messages are read under RLS and only
// for members and for the public preview (AC-06), so a non-member's page of a private channel
// never carries them (AC-07, AC-14 (1)).
export default async function ChannelPage({ params }: PageProps<"/w/[workspaceId]/c/[channelId]">) {
  const { workspaceId, channelId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  let view: ChannelView | null = null;
  if (z.uuid().safeParse(channelId).success) {
    const result = await readChannelView(userId, channelId);
    if (result.ok) view = result.channel;
  }
  // Members, and members or admins previewing a public channel (guests get no view, AC-37).
  const readable = view?.membership === "member" || view?.visibility === "public";
  if (readable) {
    // The link's workspace must be the channel's own (read under RLS, as a member).
    const { data: own } = await supabase
      .from("channel")
      .select("id")
      .eq("id", channelId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!own) view = null;
  }

  const [profile, role, sidebar, messages] = await Promise.all([
    supabase.from("profile").select("display_name, avatar_color").eq("id", userId).maybeSingle(),
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    view && readable
      ? latestMessages(supabase, workspaceId, channelId, userId)
      : Promise.resolve([]),
  ]);
  const channels = (sidebar.data ?? []).map(({ id, name, visibility }) => ({
    id,
    name,
    visibility,
  }));
  const canBrowse = role.data?.role === "member" || role.data?.role === "admin";
  const canInvite = role.data?.role === "admin";
  const nav = { workspaceId, channels, activeChannelId: channelId, canBrowse, canInvite };

  return (
    <div className="flex h-dvh">
      <ChannelSidebar {...nav} />
      <main className="flex min-w-0 flex-1 flex-col">
        <NarrowChannelMenu {...nav} />
        <RealtimeProvider>
          <ChannelScreen
            workspaceId={workspaceId}
            channelId={channelId}
            viewer={{
              id: userId,
              displayName: profile.data?.display_name ?? "",
              avatarColor: profile.data?.avatar_color ?? 0,
              role: role.data?.role ?? "member",
            }}
            initialView={view}
            initialMessages={messages}
          />
        </RealtimeProvider>
      </main>
    </div>
  );
}
