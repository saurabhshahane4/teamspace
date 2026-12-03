import { NotificationPrompt } from "@/components/notifications/notification-controls";
import { ThemeSync } from "@/components/settings/theme-sync";
import { AccessWatch } from "@/components/workspace/access-watch";
import { DeactivatedNotice } from "@/components/workspace/deactivated-notice";
import { ProfileCardProvider } from "@/components/profile/profile-card";
import { NavigationSkeleton } from "@/components/skeleton/navigation-skeleton";
import { ToastProvider } from "@/components/toast/toast-provider";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { OpenWorkspace } from "@/components/workspace/open-workspace";
import { AppRail } from "@/components/workspace/app-rail";
import { homeUnread } from "@/components/workspace/home-unread";
import { menuButtonMark } from "@/components/workspace/menu-button-mark";
import { MobileAppBar } from "@/components/workspace/mobile-app-bar";
import { SidebarDrawerProvider } from "@/components/workspace/sidebar-drawer";
import { RailMarksProvider } from "@/components/workspace/rail-marks";
import { TabBar } from "@/components/workspace/tab-bar";
import { TopBar } from "@/components/workspace/top-bar";
import { dmTabCount } from "@/lib/sidebar/dms-tab";
import { ReaderZoneProvider } from "@/lib/profile/reader-zone";
import { KeyboardInset } from "@/lib/device/keyboard-inset";
import { ActivityCountProvider } from "@/lib/activity/counts";
import { CatchUpProvider } from "@/lib/catch-up/provider";
import { readThreadUnreadCount, readUnreadConversationCount } from "@/lib/catch-up/read";
import { readMutedIds, readUnreadCount } from "@/lib/activity/read";
import { parseDensity, parseTheme } from "@/lib/settings/theme";
import { AvatarsProvider } from "@/lib/profile/avatars";
import { DeactivatedProvider } from "@/lib/profile/deactivated";
import { MuteProvider } from "@/lib/notifications/mutes";
import { ReturnToProvider } from "@/lib/navigation/provider";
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

  // AC-71: a person an admin has deactivated here has no workspace_member row any more, so every
  // read below would come back empty. They see why instead of an empty app (the pages themselves
  // answer not-found to anyone who was never a member).
  const { data: live } = await supabase
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!live) {
    const { data: dead } = await supabase
      .from("workspace_member_deactivated")
      .select("user_id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (!dead) return children;
    const { data: others } = await supabase
      .from("workspace_member")
      .select("workspace_id, workspace(name)")
      .eq("user_id", auth.user.id);
    return (
      <DeactivatedNotice
        others={(others ?? []).flatMap((row) =>
          row.workspace ? [{ id: row.workspace_id, name: row.workspace.name }] : [],
        )}
      />
    );
  }

  const [
    { data: profile },
    unread,
    muted,
    { data: pictures },
    { data: deactivated },
    { data: workspace },
    { data: channelStates },
    { data: dmStates },
    unreadsCount,
    threadsCount,
  ] = await Promise.all([
    supabase
      .from("profile")
      .select(
        "last_workspace_id, display_name, avatar_color, time_zone, theme, density, notify_dms, notify_mentions, notify_replies",
      )
      .eq("id", auth.user.id)
      .maybeSingle(),
    // Slice 11: the sidebar's Activity count and the muted channels, read as the person (RLS).
    readUnreadCount(supabase, workspaceId),
    readMutedIds(supabase),
    // AC-66: who has a picture (the profiles the viewer may read, AC-09) and AC-71: who is deactivated.
    supabase.from("profile").select("id, avatar_updated_at").not("avatar_path", "is", null),
    supabase.from("workspace_member_deactivated").select("user_id").eq("workspace_id", workspaceId),
    // AC-70: the workspace's name, in the frame's top bar; a rename re-reads it for everyone.
    supabase.from("workspace").select("name").eq("id", workspaceId).maybeSingle(),
    // AC-82: the rail's Home mark starts from the same counts as the sidebar (read as the person).
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    supabase.rpc("dm_state", { ws: workspaceId }),
    // Slice 18 (AC-89): the Unreads and Threads entries' marks, read as the person.
    readUnreadConversationCount(supabase, workspaceId).catch(() => 0),
    readThreadUnreadCount(supabase, workspaceId).catch(() => 0),
  ]);
  const conversations = [...(channelStates ?? []), ...(dmStates ?? [])];
  const unreadById = Object.fromEntries(conversations.map((row) => [row.id, row.unread_count]));
  const mentionsById = Object.fromEntries(conversations.map((row) => [row.id, row.mention_count]));
  const initialHomeUnread = homeUnread(unreadById, mentionsById, new Set(muted));
  // AC-103: the menu button's mark until a conversation page reports its live counts (which leave
  // out the conversation on screen).
  const initialMenuMark = menuButtonMark(unreadById, mentionsById, new Set(muted), null);
  // AC-110 (TL-10): the phone tab bar's DMs count, from the same reads.
  const dmIds = (dmStates ?? []).map((row) => row.id);
  const initialDmCount = dmTabCount(unreadById, mentionsById, new Set(muted), dmIds);
  const workspaceName = workspace?.name ?? "";
  const pictureVersions = Object.fromEntries(
    (pictures ?? []).map((row) => [row.id, Date.parse(row.avatar_updated_at ?? "") || 1]),
  );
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
        {/* AC-100: one toast region (polite live region) for every workspace page. */}
        <ToastProvider>
          <UserEventsProvider userId={auth.user.id}>
            <MuteProvider initial={muted}>
              <ActivityCountProvider workspaceId={workspaceId} initial={unread}>
                <CatchUpProvider
                  workspaceId={workspaceId}
                  initial={{ unreads: unreadsCount, threads: threadsCount }}
                >
                  <NotificationsProvider
                    userId={auth.user.id}
                    kinds={
                      profile
                        ? {
                            notifyDms: profile.notify_dms,
                            notifyMentions: profile.notify_mentions,
                            notifyReplies: profile.notify_replies,
                          }
                        : null
                    }
                  >
                    {/* AC-68: this browser follows the profile's theme and spacing (ADR-0021). */}
                    <ThemeSync
                      theme={parseTheme(profile?.theme)}
                      density={parseDensity(profile?.density)}
                    />
                    {/* AC-71: heartbeat and access.changed, so a deactivation reaches an open tab. */}
                    <AccessWatch workspaceId={workspaceId} />
                    {!opened && <OpenWorkspace workspaceId={workspaceId} />}
                    {/* AC-59 (Q-S13-7): a person with no saved time zone gets the browser's, once. */}
                    {!profile?.time_zone && <DefaultTimeZone />}
                    {/* AC-63: the shortcut framework and its dialogs; AC-62: who the sidebar's draft marks are for. */}
                    <ShortcutsProvider userId={auth.user.id} workspaceId={workspaceId}>
                      {/* AC-58, AC-59: the profile card every name and avatar opens (SCR-17); AC-61: the
                      viewer's saved ids for the whole layout. */}
                      <SavedProvider>
                        <AvatarsProvider versions={pictureVersions}>
                          <DeactivatedProvider ids={(deactivated ?? []).map((row) => row.user_id)}>
                            <ProfileCardProvider
                              workspaceId={workspaceId}
                              viewerId={auth.user.id}
                              viewerRole={live.role}
                            >
                              {/* The app frame (design system: chrome, size-topbar, radius-xl). AC-82: a top bar
                              (search, avatar) on the chrome backdrop, the app rail on its left, and a
                              rounded window holding the page's sidebar and main area. AC-103: below
                              `tablet` an app bar replaces the top bar and rail and the window fills the
                              screen; AC-104: at tablet width the sidebar is a drawer (ADR-0028);
                              AC-110, AC-112: below `tablet` a tab bar on the four tab roots, the app bar
                              with Back everywhere else (ADR-0029). */}
                              <RailMarksProvider
                                initialHomeUnread={initialHomeUnread}
                                initialMenuMark={initialMenuMark}
                                initialDmCount={initialDmCount}
                                dmIds={dmIds}
                              >
                                <ReaderZoneProvider zone={profile?.time_zone ?? null}>
                                  {/* AC-28, AC-10, AC-82: where Close, Back, Home and leaving go, never via /w/:id. */}
                                  <ReturnToProvider channels={channelStates ?? []}>
                                    <SidebarDrawerProvider
                                      workspaceId={workspaceId}
                                      workspaceName={workspaceName}
                                    >
                                      <div className="flex h-[calc(100dvh-var(--keyboard-inset,0px))] flex-col bg-chrome">
                                        <KeyboardInset />
                                        <TopBar
                                          workspaceId={workspaceId}
                                          workspaceName={workspaceName}
                                        />
                                        {/* After the top bar in the page: only one of them shows at a width. */}
                                        <MobileAppBar workspaceId={workspaceId} />
                                        <div className="flex min-h-0 flex-1">
                                          <AppRail
                                            workspaceId={workspaceId}
                                            workspaceName={workspaceName}
                                          />
                                          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface tablet:mr-400 tablet:mb-300 tablet:rounded-xl">
                                            {/* AC-52: the opt-in prompt, until the person answers in this browser. */}
                                            <NotificationPrompt />
                                            {children}
                                            {/* AC-101: a placeholder shaped like the next page while it loads. */}
                                            <NavigationSkeleton />
                                          </div>
                                        </div>
                                        {/* AC-110 (ADR-0029): the phone's tabs, on the four tab roots only. */}
                                        <TabBar workspaceId={workspaceId} />
                                      </div>
                                    </SidebarDrawerProvider>
                                  </ReturnToProvider>
                                </ReaderZoneProvider>
                              </RailMarksProvider>
                            </ProfileCardProvider>
                          </DeactivatedProvider>
                        </AvatarsProvider>
                      </SavedProvider>
                    </ShortcutsProvider>
                  </NotificationsProvider>
                </CatchUpProvider>
              </ActivityCountProvider>
            </MuteProvider>
          </UserEventsProvider>
        </ToastProvider>
      </RealtimeProvider>
    </PresenceProvider>
  );
}
