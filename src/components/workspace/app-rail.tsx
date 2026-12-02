"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatCount } from "@/lib/activity/href";
import { useReturnTo } from "@/lib/navigation/provider";
import { RAIL_ENTRIES, workspaceInitial, type RailEntry, type RailMark } from "./rail-entries";
import { useRailMarks } from "./rail-marks";

/**
 * AC-82 · the app rail: a narrow column on the far left with the workspace's initial and one link
 * per RAIL_ENTRIES entry (Home, Activity, Saved), each with its unread mark. From `tablet` up.
 */
export function AppRail({
  workspaceId,
  workspaceName,
}: {
  workspaceId: string;
  workspaceName: string;
}) {
  const pathname = usePathname();
  const marks = useRailMarks();
  return (
    <nav
      aria-label="Workspace"
      data-app-rail
      className="hidden min-w-1200 shrink-0 flex-col items-center gap-300 px-100 pb-300 tablet:flex"
    >
      <span
        role="img"
        aria-label={`Workspace: ${workspaceName}`}
        title={workspaceName}
        className="title flex size-control items-center justify-center rounded-lg bg-sidebar-active-bg text-sidebar-active-text"
      >
        <span aria-hidden>{workspaceInitial(workspaceName)}</span>
      </span>
      <ul className="flex flex-col items-center gap-200">
        {RAIL_ENTRIES.map((entry) => (
          <li key={entry.id}>
            <RailLink
              entry={entry}
              workspaceId={workspaceId}
              active={entry.isActive(pathname, workspaceId)}
              mark={entry.mark(marks)}
              layout="column"
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * AC-82 at narrow widths: the rail's links in a row at the top of the sidebar area, above the
 * "Channels" menu (the rail itself is hidden below `tablet`).
 */
export function NarrowRail({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const marks = useRailMarks();
  return (
    <nav aria-label="Workspace" data-narrow-rail className="bg-sidebar px-300 pt-200 tablet:hidden">
      {/* Wraps rather than overflowing: with marks (counts, dots) the five entries are wider than
        360 px, and an entry pushed past the nav sat outside its `sidebar` background (axe
        color-contrast, Slice 20 CI). */}
      <ul className="flex flex-wrap gap-x-200 gap-y-100">
        {RAIL_ENTRIES.map((entry) => (
          <li key={entry.id}>
            <RailLink
              entry={entry}
              workspaceId={workspaceId}
              active={entry.isActive(pathname, workspaceId)}
              mark={entry.mark(marks)}
              layout="row"
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function RailLink({
  entry,
  workspaceId,
  active,
  mark,
  layout,
}: {
  entry: RailEntry;
  workspaceId: string;
  active: boolean;
  mark: RailMark;
  layout: "column" | "row";
}) {
  const Icon = entry.icon;
  // AC-82 c6: Home is a real link to the conversation itself, so it opens in a new tab too.
  const { href: home } = useReturnTo(workspaceId);
  return (
    <Link
      href={entry.href(workspaceId, home)}
      aria-current={active ? "page" : undefined}
      data-rail-entry={entry.id}
      className={`relative flex items-center rounded-lg text-sidebar-text hover:bg-sidebar-hover hover:text-sidebar-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text ${
        layout === "column"
          ? "micro flex-col gap-050 px-100 py-100"
          : "small h-control gap-100 px-200"
      }`}
    >
      <span
        className={`relative flex ${layout === "column" ? "size-control-sm items-center justify-center" : ""}`}
      >
        <Icon aria-hidden size={layout === "column" ? 18 : 14} />
        {mark?.kind === "dot" && (
          <span
            aria-hidden
            data-rail-mark="dot"
            className="absolute -top-050 -right-050 size-200 rounded-pill border-2 border-chrome bg-danger"
          />
        )}
      </span>
      <span className={mark ? "font-semibold" : undefined}>{entry.label}</span>
      {mark?.kind === "dot" && <span className="sr-only"> (unread messages)</span>}
      {mark?.kind === "count" && (
        <span
          data-rail-mark="count"
          className={`rounded-pill bg-badge-bg px-100 caption text-badge-text ${
            layout === "column" ? "absolute top-050 right-050" : ""
          }`}
        >
          {formatCount(mark.count)}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}
