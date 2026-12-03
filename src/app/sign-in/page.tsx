import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { safeNextPath } from "@/lib/auth/next-path";

export const metadata: Metadata = { title: "Sign in · teamspace" };

// SCR-01 · Sign-in and its Reset password state (docs/screens.md, AC-40), in the sign-in frame
// (AC-116, Slice 22): a brand panel beside the form from `tablet`, a brand band above a form sheet
// below it. `?next=` (a path on this app only) is where a successful sign-in goes instead of the
// landing, e.g. back to SCR-14 for "Sign in to accept" (AC-38).
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next } = await searchParams;
  const path = safeNextPath(typeof next === "string" ? next : null);
  return (
    <AuthFrame>
      <SignInPanel next={path === "/" ? null : path} />
    </AuthFrame>
  );
}
