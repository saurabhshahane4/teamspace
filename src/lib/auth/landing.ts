import type { ServerSupabase } from "@/lib/supabase/server";

/**
 * Where a user lands after sign-in: their last workspace (else the first one they joined), at
 * #general if they're in it, else their first channel by name; the workspace's empty state
 * (SCR-02, AC-10) when they're in no channel there. "/" when they have no workspace.
 * Reads run as the user, under RLS.
 */
export async function landingPath(supabase: ServerSupabase, userId: string): Promise<string> {
  const { data: profile } = await supabase
    .from("profile")
    .select("last_workspace_id")
    .eq("id", userId)
    .maybeSingle();

  let workspaceId = profile?.last_workspace_id ?? null;
  if (!workspaceId) {
    const { data: first } = await supabase
      .from("workspace_member")
      .select("workspace_id")
      .eq("user_id", userId)
      .order("joined_at")
      .limit(1)
      .maybeSingle();
    workspaceId = first?.workspace_id ?? null;
  }
  if (!workspaceId) return "/";

  const { data: memberships } = await supabase
    .from("channel_member")
    .select("channel_id")
    .eq("user_id", userId)
    .eq("workspace_id", workspaceId);
  const ids = (memberships ?? []).map((m) => m.channel_id);
  if (ids.length === 0) return `/w/${workspaceId}`;

  const { data: channels } = await supabase
    .from("channel")
    .select("id, name")
    .in("id", ids)
    .is("deleted_at", null)
    .order("name");
  const channel = channels?.find((c) => c.name === "general") ?? channels?.[0];
  return channel ? `/w/${workspaceId}/c/${channel.id}` : `/w/${workspaceId}`;
}
