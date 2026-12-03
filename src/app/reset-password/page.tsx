import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Set a new password · teamspace" };

// AC-40 · The set-new-password step after the emailed link (Q-S4-3), in the sign-in frame since
// Slice 22 (AC-116). It needs the session /auth/callback created; without one, sign-in.
export default async function ResetPasswordPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  return (
    <AuthFrame>
      <SetPasswordForm />
    </AuthFrame>
  );
}
