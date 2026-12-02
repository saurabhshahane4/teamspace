"use client";

import { Clock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * SCR-02 "Scheduled" (Slice 19, AC-93, AC-94): a link to the person's scheduled messages and
 * reminders (SCR-21). Standalone so the sidebar needs one line for it (Slice 17 owns the sidebar);
 * it marks itself current from the path.
 */
export function ScheduledLink({ workspaceId }: { workspaceId: string }) {
  const href = `/w/${workspaceId}/scheduled`;
  const active = usePathname() === href;
  return (
    <Link
      href={href}
      data-sidebar-item
      aria-current={active ? "page" : undefined}
      className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus hover:bg-sidebar-hover aria-[current=page]:bg-sidebar-active-bg aria-[current=page]:text-sidebar-active-text"
    >
      <Clock aria-hidden size={14} className="shrink-0" />
      Scheduled
    </Link>
  );
}
