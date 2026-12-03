import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NewMessageButton } from "@/components/dm/new-message";
import { CatchUpTiles, HomeHeader } from "@/components/home/home-parts";
import { TabFrame } from "@/components/home/tab-frame";
import { ChannelList } from "@/components/sidebar/channel-sidebar";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Home · teamspace" };

// SCR-23 · the phone's Home tab (AC-111, ADR-0029). A page of its own, so opening it never goes
// through /w/:id's redirect (TL-2). The lists are the sidebar's own (ChannelList: Starred, the
// person's sections, Channels, Direct messages, Browse and Invite by role), read as the person
// (RLS), on the page's surface colours (`data-surface-list`). From `desktop` the fixed sidebar has
// them, so only the tiles show beside it (TL-15).
export default async function HomeTabPage({ params }: PageProps<"/w/[workspaceId]/home">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  return (
    <TabFrame supabase={supabase} workspaceId={workspaceId} userId={auth.user.id}>
      {({ nav }) => (
        <>
          <HomeHeader workspaceId={workspaceId} />
          <main
            data-home
            className="flex min-h-0 flex-1 flex-col overflow-y-auto max-tablet:pb-[5.5rem]"
          >
            <h1 className="hidden px-400 pt-400 title tablet:block">Home</h1>
            <CatchUpTiles workspaceId={workspaceId} />
            <div data-surface-list className="desktop:hidden">
              <ChannelList {...nav} entries={false} />
            </div>
          </main>
          <NewMessageButton workspaceId={workspaceId} variant="fab" />
        </>
      )}
    </TabFrame>
  );
}
