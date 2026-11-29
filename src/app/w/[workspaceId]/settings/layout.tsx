import { notFound, redirect } from "next/navigation";
import { SettingsFrame } from "@/components/settings/settings-frame";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · the Settings frame for every section (AC-65, R2-14). Members, admins and guests may
// open the personal sections; the two admin sections check the role themselves (Q-S14-1). Someone
// who isn't in the workspace gets not-found, as for any workspace page.
export default async function SettingsLayout({
  children,
  params,
}: LayoutProps<"/w/[workspaceId]/settings">) {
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
  if (!member) notFound();

  return (
    <SettingsFrame workspaceId={workspaceId} isAdmin={member.role === "admin"}>
      {children}
    </SettingsFrame>
  );
}
