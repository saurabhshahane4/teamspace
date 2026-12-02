import { redirect } from "next/navigation";
import { ThreadsScreen } from "@/components/threads/threads-screen";
import { CatchUpFrame } from "@/components/unreads/catch-up-frame";
import { readThreads, type ThreadsPage } from "@/lib/catch-up/read";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-20 · Threads (AC-87, AC-90; docs/plans/slice-18.md). The first page is read
// here, on the server, as the signed-in person: `followed_threads` is `security invoker`, and the
// parents and replies are read under RLS, so only threads they can read now appear (AC-21). The
// reply box is the existing composer; replies post through POST /api/channels/:id/messages.
export default async function ThreadsRoute({ params }: PageProps<"/w/[workspaceId]/threads">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  let initial: ThreadsPage | null = null;
  try {
    initial = await readThreads(supabase, workspaceId, userId);
  } catch {
    initial = null;
  }

  return (
    <CatchUpFrame supabase={supabase} workspaceId={workspaceId} userId={userId}>
      {() => <ThreadsScreen workspaceId={workspaceId} viewerId={userId} initial={initial} />}
    </CatchUpFrame>
  );
}
