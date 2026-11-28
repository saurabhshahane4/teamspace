"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { formatCount } from "@/lib/activity/href";
import { useActivityCounts } from "@/lib/activity/counts";

/**
 * SCR-02 "Activity" (Slice 11, AC-51): a link above "Search" with the number of unread activity
 * items, "99+" above 99. Live on every workspace page through the layout's ActivityCountProvider;
 * the hidden text keeps the badge's meaning for screen readers.
 */
export function ActivityLink({ workspaceId, active }: { workspaceId: string; active: boolean }) {
  const count = useActivityCounts()?.count ?? 0;
  return (
    <Link
      href={`/w/${workspaceId}/activity`}
      data-sidebar-item
      aria-current={active ? "page" : undefined}
      className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
    >
      <Bell aria-hidden size={14} className="shrink-0" />
      <span className={count > 0 ? "body-strong" : undefined}>Activity</span>
      {count > 0 && (
        <span
          data-activity-badge
          className="ml-auto shrink-0 rounded-pill bg-badge-bg px-150 small text-badge-text"
        >
          {formatCount(count)}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}
