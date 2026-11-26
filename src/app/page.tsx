import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { CREATE_WORKSPACE_PATH, landingPath } from "@/lib/auth/landing";
import { createClient } from "@/lib/supabase/server";

// Signed-out visitors never get here: the proxy sends them to /sign-in. Signed-in users go to
// their landing channel; someone with no workspace sees this placeholder until SCR-03 lands at
// CREATE_WORKSPACE_PATH (docs/plans/slice-4.md PR 5, task 5.4).
export default async function HomePage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    const path = await landingPath(supabase, data.user.id);
    if (path !== CREATE_WORKSPACE_PATH) redirect(path);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-200 p-600">
      <h1 className="display">teamspace</h1>
      <p className="text-ink-muted">You&apos;re not in any channels yet.</p>
      <div>
        <SignOutButton />
      </div>
    </main>
  );
}
