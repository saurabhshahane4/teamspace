import { redirect } from "next/navigation";
import { ActivityScreen } from "@/components/activity/activity-screen";
import { TabFrame } from "@/components/home/tab-frame";
import { readActivity, type ActivityPage } from "@/lib/activity/read";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-11 · Activity (AC-51; docs/plans/slice-11.md, docs/screens.md SCR-11). The
// first page is read here, on the server, as the signed-in person: `activity_feed` runs under their
// row-level security, so only what they can still read is listed. Live updates and "Show more" read
// in the browser the same way. There is no endpoint for reading. Slice 22 (AC-114, ADR-0029): on a
// phone it is one of the four tabs, so it keeps the sidebar's counts live (the tab bar's DMs count).
export default async function ActivityPageRoute({
  params,
}: PageProps<"/w/[workspaceId]/activity">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  return (
    <TabFrame supabase={supabase} workspaceId={workspaceId} userId={auth.user.id} activityActive>
      {async () => {
        let initial: ActivityPage | null = null;
        let failed = false;
        try {
          initial = await readActivity(supabase, workspaceId);
        } catch {
          failed = true;
        }
        return (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="hidden h-header items-center justify-end gap-300 border-b border-ink-muted px-400 tablet:flex" />
            <ActivityScreen workspaceId={workspaceId} initial={initial} initialFailed={failed} />
          </main>
        );
      }}
    </TabFrame>
  );
}
