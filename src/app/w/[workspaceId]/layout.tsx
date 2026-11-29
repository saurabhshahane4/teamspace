import { NotificationPrompt } from "@/components/notifications/notification-controls";
import { ProfileCardProvider } from "@/components/profile/profile-card";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { OpenWorkspace } from "@/components/workspace/open-workspace";
import { ActivityCountProvider } from "@/lib/activity/counts";
import { readMutedIds, readUnreadCount } from "@/lib/activity/read";
import { MuteProvider } from "@/lib/notifications/mutes";
import { NotificationsProvider } from "@/lib/notifications/provider";
import { PresenceProvider } from "@/lib/presence/provider";
import { RealtimeProvider, UserEventsProvider } from "@/lib/realtime/provider";
import { SavedProvider } from "@/lib/saved/provider";
import { ShortcutsProvider } from "@/lib/shortcuts/provider";
import { createClient } from "@/lib/supabase/server";

// Every workspace page (SCR-02, SCR-04, SCR-11, SCR-12, SCR-13). Opening a workspace other than the
// last one used records it, so the next sign-in lands there (AC-03, docs/plans/slice-4.md 5.5). The
// write goes through POST /api/workspaces/:wsId/open from the browser (security rule 1).
export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return children; // each page sends a signed-out visitor to SCR-01
  const [{ data: profile }, unread, muted] = await Promise.all([
    supabase
      .from("profile")
      .select("last_workspace_id, display_name, avatar_color, time_zone")
      .eq("id", auth.user.id)
      .maybeSingle(),
    // Slice 11: the sidebar's Activity count and the muted channels, read as the person (RLS).
    readUnreadCount(supabase, workspaceId),
    readMutedIds(supabase),
  ]);
  const opened = profile?.last_workspace_id === workspaceId;

  // AC-24: presence on workspace:{id} for every workspace page, kept across navigation; the
  // header avatar opens SCR-10 (ProfileMenu). Slice 11 (ADR-0019): one subscription to the
  // person's own topic for the whole layout, shared by the Activity count, mutes, notifications
  // and the channel screen; do not disturb rides on the workspace topic through PresenceProvider.
  return (
    <PresenceProvider
      workspaceId={workspaceId}
      viewer={{
        id: auth.user.id,
        displayName: profile?.display_name ?? "",
        avatarColor: profile?.avatar_color ?? 0,
      }}
    >
      <RealtimeProvider>
        <UserEventsProvider userId={auth.user.id}>
          <MuteProvider initial={muted}>
            <ActivityCountProvider workspaceId={workspaceId} initial={unread}>
              <NotificationsProvider userId={auth.user.id}>
                {!opened && <OpenWorkspace workspaceId={workspaceId} />}
                {/* AC-59 (Q-S13-7): a person with no saved time zone gets the browser's, once. */}
                {!profile?.time_zone && <DefaultTimeZone />}
                {/* AC-63: the shortcut framework and its dialogs; AC-62: who the sidebar's draft marks are for. */}
                <ShortcutsProvider userId={auth.user.id} workspaceId={workspaceId}>
                  {/* AC-58, AC-59: the profile card every name and avatar opens (SCR-17); AC-61: the
                      viewer's saved ids for the whole layout. */}
                  <SavedProvider>
                    <ProfileCardProvider workspaceId={workspaceId} viewerId={auth.user.id}>
                      {/* The app frame (design system: chrome, size-topbar, radius-xl): a top bar on the chrome
          backdrop and a rounded window holding the page's sidebar and main area. On narrow
          screens the window fills the screen. */}
                      <div className="flex h-dvh flex-col bg-chrome">
                        <div className="hidden h-topbar shrink-0 items-center px-400 tablet:flex">
                          <span className="body-strong text-sidebar-strong">teamspace</span>
                        </div>
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface tablet:mx-400 tablet:mb-300 tablet:rounded-xl">
                          {/* AC-52: the opt-in prompt, until the person answers in this browser. */}
                          <NotificationPrompt />
                          {children}
                        </div>
                      </div>
                    </ProfileCardProvider>
                  </SavedProvider>
                </ShortcutsProvider>
              </NotificationsProvider>
            </ActivityCountProvider>
          </MuteProvider>
        </UserEventsProvider>
      </RealtimeProvider>
    </PresenceProvider>
  );
}
