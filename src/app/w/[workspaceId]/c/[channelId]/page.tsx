import { notFound } from "next/navigation";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { createClient } from "@/lib/supabase/server";

// Placeholder for the channel page: Slice 0 PR 4 (task 4.5) replaces it with the message list
// and composer. It reads the channel under RLS, so a channel the user can't see is not found.
export default async function ChannelPage({ params }: PageProps<"/w/[workspaceId]/c/[channelId]">) {
  const { workspaceId, channelId } = await params;
  const supabase = await createClient();
  const { data: channel } = await supabase
    .from("channel")
    .select("name")
    .eq("id", channelId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!channel) notFound();

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-400 p-600">
      <header className="flex items-center justify-between gap-300">
        <h1 className="title-lg">#{channel.name}</h1>
        <SignOutButton />
      </header>
      <p className="text-ink-muted">Messages arrive in the next step of Slice 0.</p>
    </main>
  );
}
