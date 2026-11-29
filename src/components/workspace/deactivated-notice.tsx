import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";

/**
 * AC-71 (SCR-15 "Deactivated notice"): what a person sees in place of a workspace page once an
 * admin has turned their access off. It says what happened, offers their other workspaces and
 * "Sign out", and nothing else: the workspace's data is no longer theirs to read.
 */
export function DeactivatedNotice({ others }: { others: readonly { id: string; name: string }[] }) {
  return (
    <main
      data-deactivated-notice
      className="flex h-dvh flex-col items-center justify-center gap-400 bg-surface p-600 text-center"
    >
      <h1 className="title">Your access to this workspace was turned off</h1>
      <p className="body text-ink-muted">Ask an admin if this is a mistake.</p>
      {others.length > 0 && (
        <nav aria-label="Your other workspaces" className="flex flex-col gap-200">
          {others.map((workspace) => (
            <Link
              key={workspace.id}
              href={`/w/${workspace.id}`}
              className="body-strong text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              Open {workspace.name}
            </Link>
          ))}
        </nav>
      )}
      <SignOutButton />
    </main>
  );
}
