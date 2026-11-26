import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Set a new password · teamspace" };

// AC-40 · The set-new-password step after the emailed link (Q-S4-3: built in the SCR-01 layout
// until a design exists). It needs the session /auth/callback created; without one, sign-in.
export default async function ResetPasswordPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center gap-600 p-400">
      <p className="display" aria-hidden>
        teamspace
      </p>
      <SetPasswordForm />
    </main>
  );
}
