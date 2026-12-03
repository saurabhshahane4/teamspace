"use client";

import { Bookmark, ChevronRight, Clock, Settings, UserPlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Avatar } from "@/components/channel/message-list";
import { ProfileControls } from "@/components/workspace/profile-menu";
import { usePresence } from "@/lib/presence/provider";

const STATE = { online: "Active", away: "Away", none: "Status unknown" } as const;

/**
 * SCR-25 · the phone's You tab (AC-115, ADR-0029, TL-6). The person's avatar, name and presence,
 * then SCR-10's own controls (status, online or away, do not disturb, browser notifications; one
 * implementation, shared with the profile menu), then rows for Saved, Scheduled, Preferences and,
 * for admins, Invite people (the same rule as the sidebar's link, PRD §2.2), then Sign out. Only
 * features that exist are listed (TL-14).
 */
export function YouScreen({ workspaceId, canInvite }: { workspaceId: string; canInvite: boolean }) {
  const presence = usePresence();
  const rows: { href: string; label: string; icon: LucideIcon }[] = [
    { href: `/w/${workspaceId}/saved`, label: "Saved items", icon: Bookmark },
    { href: `/w/${workspaceId}/scheduled`, label: "Scheduled messages", icon: Clock },
    { href: `/w/${workspaceId}/settings`, label: "Preferences", icon: Settings },
    ...(canInvite
      ? [{ href: `/w/${workspaceId}/invite`, label: "Invite people", icon: UserPlus }]
      : []),
  ];
  const viewer = presence?.viewer;
  const status = viewer ? presence.customStatusOf(viewer.id) : null;
  return (
    <main data-you className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface-subtle">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-400 px-400 pt-400 pb-600 max-tablet:pt-[max(var(--space-400),env(safe-area-inset-top,0px))]">
        {viewer && (
          <section aria-labelledby="you-name" className="flex items-center gap-300">
            <span className="flex shrink-0 scale-125 p-100">
              <Avatar name={viewer.displayName} color={viewer.avatarColor} userId={viewer.id} />
            </span>
            <div className="flex min-w-0 flex-col">
              <h1 id="you-name" className="display truncate">
                {viewer.displayName}
              </h1>
              <p data-you-presence className="body text-ink-muted">
                {STATE[presence.statusOf(viewer.id)]}
                {status && (
                  <>
                    {" · "}
                    <span aria-hidden>{status.emoji}</span> {status.text}
                  </>
                )}
              </p>
            </div>
          </section>
        )}

        <section
          aria-label="Status and notifications"
          className="flex flex-col gap-400 rounded-xl bg-surface p-400"
        >
          <ProfileControls />
        </section>

        <nav aria-label="Your places" className="overflow-hidden rounded-xl bg-surface">
          <ul className="flex flex-col divide-y divide-ink-muted/20">
            {rows.map((row) => {
              const Icon = row.icon;
              return (
                <li key={row.href}>
                  <Link
                    href={row.href}
                    className="flex min-h-[52px] items-center gap-300 px-400 body text-ink hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                  >
                    <Icon aria-hidden size={20} className="shrink-0 text-ink-muted" />
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    <ChevronRight aria-hidden size={18} className="shrink-0 text-ink-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <SignOutButton className="flex h-1200 w-full items-center justify-center rounded-xl bg-surface body-strong text-danger disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus" />
      </div>
    </main>
  );
}
