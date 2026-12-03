"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ProfileMenu } from "./profile-menu";
import { MenuButton } from "./sidebar-drawer";

const noSubscription = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * AC-82 · the top bar (from `tablet` up): a search field in the middle that opens search (SCR-08)
 * and shows the Ctrl/⌘+K hint, and the person's avatar with presence on the right, which opens
 * the profile menu (SCR-10). The field is a link styled as a field: search itself, with its
 * filters, is SCR-08 (Q-S16-4). Ctrl/⌘+K stays the quick switcher (AC-63), whose last option
 * searches messages.
 */
export function TopBar({
  workspaceId,
  workspaceName,
}: {
  workspaceId: string;
  workspaceName: string;
}) {
  // "Ctrl K" on the server and elsewhere; "⌘K" on Apple devices once in the browser.
  const apple = useSyncExternalStore(noSubscription, isApple, () => false);
  return (
    // A banner landmark (the pages' own headers are inside main), holding the avatar.
    <header
      data-top-bar
      className="hidden h-topbar shrink-0 items-center gap-300 px-400 tablet:grid tablet:grid-cols-[1fr_minmax(0,36rem)_1fr]"
    >
      {/* AC-104: from `tablet` to `desktop` the sidebar is a drawer, opened from here. */}
      <div className="flex items-center">
        <MenuButton className="hidden tablet:flex desktop:hidden" />
      </div>
      {/* The name comes from the visible text ("Search Acme"); the shortcut hint is decorative. */}
      <Link
        href={`/w/${workspaceId}/search`}
        className="small flex h-control-sm items-center gap-200 rounded-md bg-sidebar-hover px-300 text-sidebar-text hover:text-sidebar-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
      >
        <Search aria-hidden size={14} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          Search <span data-workspace-name>{workspaceName}</span>
        </span>
        <kbd
          aria-hidden
          data-shortcut-hint
          className="caption rounded-sm border border-sidebar-text/40 px-100"
        >
          {apple ? "⌘K" : "Ctrl K"}
        </kbd>
      </Link>
      <div className="flex justify-end">
        <ProfileMenu placement="top-bar" />
      </div>
    </header>
  );
}
