"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { pageTitle } from "@/lib/device/pointer";
import { ProfileMenu } from "./profile-menu";
import { MenuButton, useSidebarDrawer } from "./sidebar-drawer";

/**
 * AC-103 · the narrow app bar (SCR-22, below `tablet`, where the top bar and rail are hidden): the
 * menu button that opens the sidebar drawer, the page's title (shortened), Search (SCR-08) and the
 * person's avatar with presence, which opens the profile menu (SCR-10). 48 px, on the chrome
 * backdrop, below the notch (AC-109).
 */
export function MobileAppBar({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const drawer = useSidebarDrawer();
  const title = drawer?.title ?? pageTitle(pathname, workspaceId) ?? drawer?.workspaceName ?? "";
  return (
    <header data-app-bar className="shrink-0 bg-chrome pt-safe pr-safe pl-safe tablet:hidden">
      <div className="flex h-appbar items-center gap-100 px-100">
        <MenuButton className="flex" />
        <p
          data-app-bar-title
          className={`title min-w-0 flex-1 truncate text-sidebar-strong ${drawer?.available ? "" : "pl-300"}`}
        >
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
