import { OpenWorkspace } from "@/components/workspace/open-workspace";
import { PresenceProvider } from "@/lib/presence/provider";
import { createClient } from "@/lib/supabase/server";

// Every workspace page (SCR-02, SCR-04, SCR-12, SCR-13). Opening a workspace other than the last
// one used records it, so the next sign-in lands there (AC-03, docs/plans/slice-4.md 5.5). The
// write goes through POST /api/workspaces/:wsId/open from the browser (security rule 1).
export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return children; // each page sends a signed-out visitor to SCR-01
  const { data: profile } = await supabase
    .from("profile")
    .select("last_workspace_id, display_name, avatar_color")
    .eq("id", auth.user.id)
    .maybeSingle();
  const opened = profile?.last_workspace_id === workspaceId;

  // AC-24: presence on workspace:{id} for every workspace page, kept across navigation; the
  // header avatar opens SCR-10 (ProfileMenu).
  return (
    <PresenceProvider
      workspaceId={workspaceId}
      viewer={{
        id: auth.user.id,
        displayName: profile?.display_name ?? "",
        avatarColor: profile?.avatar_color ?? 0,
      }}
    >
      {!opened && <OpenWorkspace workspaceId={workspaceId} />}
      {children}
    </PresenceProvider>
  );
}
