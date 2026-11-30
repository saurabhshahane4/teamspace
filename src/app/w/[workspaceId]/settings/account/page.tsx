import { redirect } from "next/navigation";
import { AccountSettings } from "@/components/settings/account-settings";
import { createClient } from "@/lib/supabase/server";

// SCR-15 · Settings → Account (AC-69): the sign-in email, read-only, from the verified user
// (security rule 5).
export default async function AccountSettingsPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  return (
    <>
      <h1 className="title mb-400">Account</h1>
      <AccountSettings email={auth.user.email ?? ""} />
    </>
  );
}
