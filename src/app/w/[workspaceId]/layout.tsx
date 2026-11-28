import { OpenWorkspace } from "@/components/workspace/open-workspace";
import { PresenceProvider } from "@/lib/presence/provider";
import { ShortcutsProvider } from "@/lib/shortcuts/provider";
import { createClient } from "@/lib/supabase/server";

// Every workspace page (SCR-02, SCR-04, SCR-12, SCR-13). Opening a workspace other than the last
// one used records it, so the next sign-in lands there (AC-03, docs/plans/slice-4.md 5.5). The
// write goes through POST /api/workspaces/:wsId/open from the browser (security rule 1).
export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return children; // each page sends a signed-out visitor to SCR-01
  const { data: profile } = await supabase
    .from("profile")
    .select("last_workspace_id, display_name, avatar_color")
    .eq("id", auth.user.id)
    .maybeSingle();
  const opened = profile?.last_workspace_id === workspaceId;

  // AC-24: presence on workspace:{id} for every workspace page, kept across navigation; the
  // header avatar opens SCR-10 (ProfileMenu).
  return (
    <PresenceProvider
      workspaceId={workspaceId}
      viewer={{
        id: auth.user.id,
        displayName: profile?.display_name ?? "",
        avatarColor: profile?.avatar_color ?? 0,
      }}
    >
      {!opened && <OpenWorkspace workspaceId={workspaceId} />}
      {/* AC-63: the shortcut framework and its dialogs; AC-62: who the sidebar's draft marks are for. */}
      <ShortcutsProvider userId={auth.user.id} workspaceId={workspaceId}>
        {/* The app frame (design system: chrome, size-topbar, radius-xl): a top bar on the chrome
          backdrop and a rounded window holding the page's sidebar and main area. On narrow
          screens the window fills the screen. */}
        <div className="flex h-dvh flex-col bg-chrome">
          <div className="hidden h-topbar shrink-0 items-center px-400 tablet:flex">
            <span className="body-strong text-sidebar-strong">teamspace</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface tablet:mx-400 tablet:mb-300 tablet:rounded-xl">
            {children}
          </div>
        </div>
      </ShortcutsProvider>
    </PresenceProvider>
  );
}
