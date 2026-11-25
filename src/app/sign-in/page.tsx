import type { Metadata } from "next";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = { title: "Sign in · teamspace" };

// SCR-01 · Sign-in (docs/screens.md). Single column at all widths, form max width 400 px.
export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center gap-600 p-400">
      <h1 className="display">teamspace</h1>
      <SignInForm />
    </main>
  );
}
