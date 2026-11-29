import { redirect } from "next/navigation";
import { ProfileSettings } from "@/components/settings/profile-settings";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · Settings → Profile (AC-66): display name, title, time zone and picture, read as the
// person (RLS). Every field saves on its own from the client component.
export default async function ProfileSettingsPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const { data: profile } = await supabase
    .from("profile")
    .select("display_name, avatar_color, title, time_zone")
    .eq("id", auth.user.id)
    .maybeSingle();

  return (
    <>
      <h1 className="title mb-400">Profile</h1>
      <ProfileSettings
        userId={auth.user.id}
        displayName={profile?.display_name ?? ""}
        avatarColor={profile?.avatar_color ?? 1}
        title={profile?.title ?? ""}
        timeZone={profile?.time_zone ?? null}
      />
    </>
  );
}
