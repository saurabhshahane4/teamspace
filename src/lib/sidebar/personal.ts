import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILT_IN_SECTIONS, type BuiltInSection } from "@/lib/contracts/sidebar";
import type { Database } from "@/lib/supabase/database.types";
import { EMPTY_PERSONAL, type PersonalSidebar } from "./arrange";

// Slice 17 (docs/api.md §4 "Sidebar sections") · the person's stars, sections, placements and
// collapsed sections, read straight from Supabase as the person. RLS returns only their own rows,
// and only stars and placements of conversations they can still read (AC-84).

const isBuiltIn = (value: string): value is BuiltInSection =>
  (BUILT_IN_SECTIONS as readonly string[]).includes(value);

/** The four reads together; a failed read gives an empty sidebar arrangement, not an error page. */
export async function readPersonalSidebar(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
): Promise<PersonalSidebar> {
  const [stars, sections, placements, collapsed] = await Promise.all([
    supabase.from("sidebar_star").select("channel_id"),
    supabase
      .from("sidebar_section")
      .select("id, name, collapsed")
      .eq("workspace_id", workspaceId)
      .order("created_at")
      .order("id"),
    supabase.from("sidebar_placement").select("channel_id, section_id"),
    supabase.from("sidebar_collapsed").select("section").eq("workspace_id", workspaceId),
  ]);
  if (stars.error || sections.error || placements.error || collapsed.error) return EMPTY_PERSONAL;
  return {
    stars: (stars.data ?? []).map((row) => row.channel_id),
    sections: sections.data ?? [],
    placements: Object.fromEntries(
      (placements.data ?? []).map((row) => [row.channel_id, row.section_id]),
    ),
    collapsed: (collapsed.data ?? []).map((row) => row.section).filter(isBuiltIn),
  };
}
