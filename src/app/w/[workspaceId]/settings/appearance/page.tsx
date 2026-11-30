import { redirect } from "next/navigation";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { parseDensity, parseTheme } from "@/lib/settings/theme";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · Settings → Appearance (AC-68, ADR-0021): the saved theme and spacing, from the profile
// (the cookies only mirror it).
export default async function AppearanceSettingsPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const { data: profile } = await supabase
    .from("profile")
    .select("theme, density")
    .eq("id", auth.user.id)
    .maybeSingle();

  return (
    <>
      <h1 className="title mb-400">Appearance</h1>
      <AppearanceSettings
        theme={parseTheme(profile?.theme)}
        density={parseDensity(profile?.density)}
      />
    </>
  );
}
