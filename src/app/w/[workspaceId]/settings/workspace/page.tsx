import { notFound, redirect } from "next/navigation";
import { WorkspaceSettings } from "@/components/settings/workspace-settings";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · Settings → Workspace (AC-70): admins only. Anyone else gets the AC-37-style not-found
// with status 404 (Q-S14-1); the rename route checks the role again (ADR-0004).
export default async function WorkspaceSettingsPage({
  params,
}: PageProps<"/w/[workspaceId]/settings/workspace">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  const [{ data: member }, { data: workspace }] = await Promise.all([
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    supabase.from("workspace").select("name").eq("id", workspaceId).maybeSingle(),
  ]);
  if (member?.role !== "admin" || !workspace) notFound();

  return (
    <>
      <h1 className="title mb-400">Workspace</h1>
      <WorkspaceSettings workspaceId={workspaceId} name={workspace.name} />
    </>
  );
}
