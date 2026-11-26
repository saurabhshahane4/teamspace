import { OpenWorkspace } from "@/components/workspace/open-workspace";
import { createClient } from "@/lib/supabase/server";

// Every workspace page (SCR-02, SCR-04, SCR-13). Opening a workspace other than the last one used
// records it, so the next sign-in lands there (AC-03, docs/plans/slice-4.md 5.5). The write goes
// through POST /api/workspaces/:wsId/open from the browser (security rule 1).
export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  let opened = true;
  if (auth.user) {
    const { data: profile } = await supabase
      .from("profile")
      .select("last_workspace_id")
      .eq("id", auth.user.id)
      .maybeSingle();
    opened = profile?.last_workspace_id === workspaceId;
  }

  return (
    <>
      {!opened && <OpenWorkspace workspaceId={workspaceId} />}
      {children}
    </>
  );
}
