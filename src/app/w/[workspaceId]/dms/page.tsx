import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DmsScreen } from "@/components/dm/dms-screen";
import { TabFrame } from "@/components/home/tab-frame";
import { readDmPreviews, type LastMessage } from "@/lib/sidebar/previews";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Direct messages · teamspace" };

// SCR-24 · the phone's DMs tab (AC-113, ADR-0029). The conversations come from `dm_state` and the
// last messages from one embedded read of `channel` and `message` (TL-4), both as the signed-in
// person under row-level security: only conversations they're in, never the service role.
export default async function DmsTabPage({ params }: PageProps<"/w/[workspaceId]/dms">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  return (
    <TabFrame supabase={supabase} workspaceId={workspaceId} userId={userId}>
      {async ({ dms }) => {
        let previews: Record<string, LastMessage> = {};
        try {
          previews = await readDmPreviews(
            supabase,
            dms.map((dm) => dm.id),
          );
        } catch {
          // The list still shows, without previews; the next event re-reads them.
        }
        const { data: me } = await supabase
          .from("profile")
          .select("display_name")
          .eq("id", userId)
          .maybeSingle();
        return (
          <DmsScreen
            workspaceId={workspaceId}
            viewerId={userId}
            viewerName={me?.display_name ?? ""}
            initial={dms.map((dm) => ({ ...dm, last: previews[dm.id] ?? null }))}
          />
        );
      }}
    </TabFrame>
  );
}
