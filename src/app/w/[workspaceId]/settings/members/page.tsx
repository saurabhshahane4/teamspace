import { notFound, redirect } from "next/navigation";
import { MembersSettings } from "@/components/settings/members-settings";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · Settings → Members (AC-71): admins only, not-found with status 404 for anyone else
// (Q-S14-1). The list itself comes from GET /api/workspaces/:id/members, which carries the
// emails and checks the role again.
export default async function MembersSettingsPage({
  params,
}: PageProps<"/w/[workspaceId]/settings/members">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  const { data: member } = await supabase
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (member?.role !== "admin") notFound();

  return (
    <>
      <h1 className="title mb-400">Members</h1>
      <MembersSettings workspaceId={workspaceId} viewerId={auth.user.id} />
    </>
  );
}
