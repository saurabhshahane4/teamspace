import { redirect } from "next/navigation";
import { landingPath } from "@/lib/auth/landing";
import { createClient } from "@/lib/supabase/server";

// Signed-out visitors never get here: the proxy sends them to /sign-in. Signed-in users go where
// sign-in would send them: their last workspace (AC-03), or SCR-03 with no workspace (AC-04).
export default async function HomePage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  redirect(await landingPath(supabase, data.user.id));
}
