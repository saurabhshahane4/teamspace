import type { Metadata } from "next";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { safeNextPath } from "@/lib/auth/next-path";

export const metadata: Metadata = { title: "Sign in · teamspace" };

// SCR-01 · Sign-in and its Reset password state (docs/screens.md, AC-40). Single column at all
// widths, form max width 400 px. `?next=` (a path on this app only) is where a successful sign-in
// goes instead of the landing, e.g. back to SCR-14 for "Sign in to accept" (AC-38).
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next } = await searchParams;
  const path = safeNextPath(typeof next === "string" ? next : null);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center gap-600 p-400">
      <h1 className="display">teamspace</h1>
      <SignInPanel next={path === "/" ? null : path} />
    </main>
  );
}
