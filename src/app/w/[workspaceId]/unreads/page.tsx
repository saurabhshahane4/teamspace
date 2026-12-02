import { redirect } from "next/navigation";
import { CatchUpFrame } from "@/components/unreads/catch-up-frame";
import { UnreadsScreen } from "@/components/unreads/unreads-screen";
import { readUnreads, type UnreadConversation } from "@/lib/catch-up/read";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-19 · Unreads (AC-86; docs/plans/slice-18.md). The list is read here, on the
// server, as the signed-in person: `unread_conversations` is `security invoker` and the messages are
// read under RLS, so a conversation they can't read now never appears. Live updates read in the
// browser the same way; "Mark as read" goes through POST /api/workspaces/:wsId/unreads/read.
export default async function UnreadsPage({ params }: PageProps<"/w/[workspaceId]/unreads">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  let initial: UnreadConversation[] | null = null;
  try {
    initial = await readUnreads(supabase, workspaceId, userId);
  } catch {
    initial = null;
  }

  return (
    <CatchUpFrame supabase={supabase} workspaceId={workspaceId} userId={userId}>
      {() => <UnreadsScreen workspaceId={workspaceId} viewerId={userId} initial={initial} />}
    </CatchUpFrame>
  );
}
