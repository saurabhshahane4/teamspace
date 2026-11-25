import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { MessageList } from "@/components/channel/message-list";
import { latestMessages } from "@/lib/messages/read";
import { RealtimeProvider } from "@/lib/realtime/provider";
import { createClient } from "@/lib/supabase/server";

// SCR-04 · Channel, Slice 0 version: latest 50 top-level messages read under RLS (ADR-0011:
// first render on the server), live delivery and a composer for members.
export default async function ChannelPage({ params }: PageProps<"/w/[workspaceId]/c/[channelId]">) {
  const { workspaceId, channelId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  const { data: channel } = await supabase
    .from("channel")
    .select("id, name")
    .eq("id", channelId)
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!channel) notFound();

  const [membership, profile, role, messages] = await Promise.all([
    supabase
      .from("channel_member")
      .select("user_id")
      .eq("channel_id", channelId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("profile").select("display_name, avatar_color").eq("id", userId).maybeSingle(),
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    latestMessages(supabase, workspaceId, channelId, userId),
  ]);

  return (
    <main className="mx-auto flex h-dvh max-w-3xl flex-col">
      <header className="flex h-header items-center justify-between gap-300 border-b border-ink-muted px-400">
        <h1 className="title">#{channel.name}</h1>
        <SignOutButton />
      </header>
      <RealtimeProvider>
        <MessageList
          workspaceId={workspaceId}
          channelId={channelId}
          channelName={channel.name}
          viewer={{
            id: userId,
            displayName: profile.data?.display_name ?? "",
            avatarColor: profile.data?.avatar_color ?? 0,
            role: role.data?.role ?? "member",
          }}
          initialMessages={messages}
          canPost={Boolean(membership.data)}
        />
      </RealtimeProvider>
    </main>
  );
}
