"use client";

import { ChevronLeft, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { pageTitle } from "@/lib/device/pointer";
import { useBackToTab } from "@/lib/navigation/provider";
import { tabOf } from "@/lib/navigation/tabs";
import { ProfileMenu } from "./profile-menu";
import { useSidebarDrawer } from "./sidebar-drawer";

/**
 * AC-103, AC-112 · the narrow app bar (SCR-22, below `tablet`, where the top bar and rail are
 * hidden) on every screen that isn't a phone tab: Back to the tab the person came from (Slice 22,
 * ADR-0029; it replaced the menu button and drawer), the page's title (shortened), Search (SCR-08)
 * and the person's avatar with presence, which opens the profile menu (SCR-10). 48 px, on the
 * chrome backdrop, below the notch (AC-109). The four tabs have their own headers and no app bar.
 */
export function MobileAppBar({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const drawer = useSidebarDrawer();
  const back = useBackToTab(workspaceId);
  if (tabOf(pathname, workspaceId)) return null;
  const title = drawer?.title ?? pageTitle(pathname, workspaceId) ?? drawer?.workspaceName ?? "";
  return (
    <header data-app-bar className="shrink-0 bg-chrome pt-safe pr-safe pl-safe tablet:hidden">
      <div className="flex h-appbar items-center gap-100 px-100">
        <Link
          href={back.href}
          aria-label={back.label}
          data-back
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            back.go();
          }}
          className="flex size-touch shrink-0 items-center justify-center rounded-md text-sidebar-strong hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <ChevronLeft aria-hidden size={24} />
        </Link>
        <p data-app-bar-title className="title min-w-0 flex-1 truncate text-sidebar-strong">
          {title}
        </p>
        <Link
          href={`/w/${workspaceId}/search`}
          aria-label="Search"
          className="flex size-touch shrink-0 items-center justify-center rounded-md text-sidebar-strong hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <Search aria-hidden size={20} />
        </Link>
        <span className="flex size-touch shrink-0 items-center justify-center">
          <ProfileMenu placement="app-bar" />
        </span>
      </div>
    </header>
  );
}
