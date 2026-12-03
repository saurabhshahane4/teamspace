"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { formatCount } from "@/lib/activity/href";
import { RAIL_ENTRIES, workspaceInitial } from "@/components/workspace/rail-entries";
import { useRailMarks } from "@/components/workspace/rail-marks";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { useSidebarDrawer } from "@/components/workspace/sidebar-drawer";

/**
 * AC-111 (SCR-23) · the Home tab's header on a phone: the workspace's initial and name, the
 * person's avatar with presence (opens the profile menu, SCR-10) and a search field that opens
 * search (SCR-08; a link styled as a field, as the top bar's). On the sidebar colour, below the
 * notch. Hidden from `tablet`, where the top bar has search and the avatar.
 */
export function HomeHeader({ workspaceId }: { workspaceId: string }) {
  const name = useSidebarDrawer()?.workspaceName ?? "";
  return (
    <header data-home-header className="shrink-0 bg-sidebar pt-safe pr-safe pl-safe tablet:hidden">
      <div className="flex flex-col gap-300 px-400 pt-300 pb-400">
        <div className="flex items-center gap-300">
          <span
            role="img"
            aria-label={`Workspace: ${name}`}
            className="title flex size-1000 shrink-0 items-center justify-center rounded-lg bg-sidebar-active-bg text-sidebar-active-text"
          >
            <span aria-hidden>{workspaceInitial(name)}</span>
          </span>
          <h1 data-workspace-heading className="title min-w-0 flex-1 truncate text-sidebar-strong">
            {name}
          </h1>
          <span className="flex size-touch shrink-0 items-center justify-center">
            <ProfileMenu placement="home" />
          </span>
        </div>
        <Link
          href={`/w/${workspaceId}/search`}
          className="flex h-touch items-center gap-200 rounded-lg bg-sidebar-hover px-300 body text-sidebar-text hover:text-sidebar-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <Search aria-hidden size={18} className="shrink-0" />
          <span className="min-w-0 truncate">Search {name}</span>
        </Link>
      </div>
    </header>
  );
}

const TILES = ["unreads", "threads", "saved"] as const;

/**
 * AC-111 (SCR-23) · the catch-up tiles: Unreads, Threads and Saved, each with the rail's mark
 * (AC-89; Saved never has one). The entries and marks come from RAIL_ENTRIES, as the rail's do.
 */
export function CatchUpTiles({ workspaceId }: { workspaceId: string }) {
  const marks = useRailMarks();
  const entries = TILES.map((id) => RAIL_ENTRIES.find((entry) => entry.id === id)!);
  return (
    <nav aria-label="Catch up" className="grid grid-cols-3 gap-200 px-400 pt-400 pb-200">
      {entries.map((entry) => {
        const Icon = entry.icon;
        const mark = entry.mark(marks);
        return (
          <Link
            key={entry.id}
            href={entry.href(workspaceId, "")}
            data-tile={entry.id}
            className="flex min-w-0 flex-col gap-150 rounded-xl bg-surface-subtle px-300 py-300 text-ink hover:bg-sidebar-active-bg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <span className="flex items-center justify-between gap-100">
              <Icon aria-hidden size={20} className="shrink-0 text-accent" />
              {mark?.kind === "count" && (
                <span
                  aria-hidden
                  data-tile-mark
                  className="rounded-pill bg-badge-bg px-150 caption font-semibold text-badge-text"
                >
                  {formatCount(mark.count)}
                </span>
              )}
            </span>
            <span className="truncate body-strong">
              {entry.label}
              {mark?.kind === "count" && <span className="sr-only">, {mark.count} unread</span>}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
