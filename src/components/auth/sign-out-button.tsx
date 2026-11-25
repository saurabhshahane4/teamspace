"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Ends the session (POST /api/auth/sign-out) and returns to SCR-01. */
export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      await fetch("/api/auth/sign-out", { method: "POST" });
    } finally {
      router.replace("/sign-in");
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={pending}
      className="h-control rounded-md border border-ink-muted px-300 body text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
    >
      Sign out
    </button>
  );
}
