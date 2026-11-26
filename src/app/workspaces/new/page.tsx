import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CreateWorkspaceForm } from "@/components/auth/create-workspace-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Create workspace · teamspace" };

// SCR-03 · Create workspace (AC-04, AC-39). Where sign-in and `/` send a user who belongs to no
// workspace (J-01 X3). Single column at all widths.
export default async function CreateWorkspacePage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center gap-600 p-400">
      <p className="display" aria-hidden>
        teamspace
      </p>
      <h1 className="title">You&apos;re not in a workspace yet</h1>
      <CreateWorkspaceForm />
      <div>
        <SignOutButton />
      </div>
    </main>
  );
}
