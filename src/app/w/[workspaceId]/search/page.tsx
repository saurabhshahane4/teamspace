import { redirect } from "next/navigation";
import { ChannelNotFound } from "@/components/channel/not-found";
import { SearchScreen } from "@/components/search/search-screen";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { RealtimeProvider } from "@/lib/realtime/provider";
import { parseQuery } from "@/lib/search/query";
import { searchMessages, type SearchPage } from "@/lib/search/read";
import { readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";

// SCR-02 frame with SCR-08 · Search (AC-48; docs/plans/slice-10.md, ADR-0018). The first page of
// results is read here, on the server, as the signed-in person: the function lists only what they
// can read now, and names, `from:` and membership come from tables under their own RLS. "Show more"
// reads the next pages in the browser the same way. There is no endpoint.
export default async function SearchPageRoute({
  params,
  searchParams,
}: PageProps<"/w/[workspaceId]/search">) {
  const { workspaceId } = await params;
  const { q } = await searchParams;
  const text = typeof q === "string" ? q : "";
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  const [role, sidebar, dms] = await Promise.all([
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    readDms(supabase, workspaceId),
  ]);
  const channels = (sidebar.data ?? []).map(
    ({ id, name, visibility, mention_count, unread_count }) => ({
      mentionCount: mention_count,
      unreadCount: unread_count,
      id,
      name,
      visibility,
    }),
  );
  const canBrowse = role.data?.role === "member" || role.data?.role === "admin";
  const canInvite = role.data?.role === "admin";
  const nav = {
    workspaceId,
    channels,
    dms,
    activeChannelId: null,
    browseActive: false,
    searchActive: true,
    canBrowse,
    canInvite,
  };

  let initial: SearchPage | null = null;
  let failed = false;
  if (role.data) {
    try {
      initial = await searchMessages(supabase, workspaceId, parseQuery(text), userId);
    } catch {
      failed = true;
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <ChannelSidebar {...nav} />
      <main className="flex min-w-0 flex-1 flex-col">
        <NarrowChannelMenu {...nav} />
        <header className="flex h-header items-center justify-end gap-300 border-b border-ink-muted px-400">
          <ProfileMenu />
        </header>
        {role.data ? (
          <RealtimeProvider>
            <SearchScreen
              // A new search is a new screen: the loaded pages and the error state start over.
              key={text}
              workspaceId={workspaceId}
              viewerId={userId}
              text={text}
              initial={initial}
              initialFailed={failed}
            />
          </RealtimeProvider>
        ) : (
          <ChannelNotFound />
        )}
      </main>
    </div>
  );
}
