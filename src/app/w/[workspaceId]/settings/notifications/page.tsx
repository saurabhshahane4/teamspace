import { redirect } from "next/navigation";
import { NotificationsSettings } from "@/components/settings/notifications-settings";
import { readMutedIds } from "@/lib/activity/read";
import { conversationLabel } from "@/lib/channels/label";
import { readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · Settings → Notifications (AC-67): which kinds notify, the muted conversations of this
// workspace (the person's own rows, under RLS) and the do-not-disturb schedule.
export default async function NotificationsSettingsPage({
  params,
}: PageProps<"/w/[workspaceId]/settings/notifications">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  const [{ data: profile }, { data: schedule }, mutedIds, channels, dms] = await Promise.all([
    supabase
      .from("profile")
      .select("time_zone, notify_dms, notify_mentions, notify_replies")
      .eq("id", auth.user.id)
      .maybeSingle(),
    supabase
      .from("dnd_schedule")
      .select("enabled, days, start_minute, end_minute")
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    readMutedIds(supabase),
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    readDms(supabase, workspaceId),
  ]);

  const names = new Map<string, string>([
    ...(channels.data ?? []).map((c) => [c.id, conversationLabel("channel", c.name)] as const),
    ...dms.map((dm) => [dm.id, dm.title] as const),
  ]);
  const muted = mutedIds.flatMap((id) => (names.has(id) ? [{ id, label: names.get(id)! }] : []));

  return (
    <>
      <h1 className="title mb-400">Notifications</h1>
      <NotificationsSettings
        kinds={{
          notifyDms: profile?.notify_dms ?? true,
          notifyMentions: profile?.notify_mentions ?? true,
          notifyReplies: profile?.notify_replies ?? true,
        }}
        schedule={
          schedule
            ? {
                enabled: schedule.enabled,
                days: schedule.days,
                startMinute: schedule.start_minute,
                endMinute: schedule.end_minute,
              }
            : null
        }
        timeZone={profile?.time_zone ?? null}
        muted={muted}
      />
    </>
  );
}
