"use client";

import { ArrowLeft, Bell, Palette, Settings, Shield, User, Users, Building2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ProfileMenu } from "@/components/workspace/profile-menu";
import { useReturnTo } from "@/lib/navigation/provider";

const SECTIONS = [
  { slug: "profile", label: "Profile", icon: User, admin: false },
  { slug: "notifications", label: "Notifications", icon: Bell, admin: false },
  { slug: "appearance", label: "Appearance", icon: Palette, admin: false },
  { slug: "account", label: "Account", icon: Shield, admin: false },
  { slug: "workspace", label: "Workspace", icon: Building2, admin: true },
  { slug: "members", label: "Members", icon: Users, admin: true },
] as const;

/**
 * SCR-15 · the Settings frame (AC-65, R2-14): a section list and the open section. Below 768 px
 * they show one at a time: `/settings` is the list, a section hides it and shows "Settings" as a
 * way back. From 768 px both show. Admins also see Workspace and Members; everyone else is never
 * offered them (and gets not-found if they type the address, Q-S14-1).
 */
export function SettingsFrame({
  workspaceId,
  isAdmin,
  children,
}: {
  workspaceId: string;
  isAdmin: boolean;
  children: ReactNode;
}) {
  const base = `/w/${workspaceId}/settings`;
  const pathname = usePathname();
  const onIndex = pathname === base || pathname === `${base}/`;
  // AC-28: straight to the last conversation or #general, not /w/:id (a redirect, blank screen).
  const returnTo = useReturnTo(workspaceId);
  const sections = SECTIONS.filter((section) => isAdmin || !section.admin);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-settings>
      <header className="flex h-header shrink-0 items-center gap-300 border-b border-ink-muted px-400">
        <Link
          href={returnTo.href}
          className="flex h-control items-center gap-100 rounded-md px-200 body text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          <ArrowLeft aria-hidden size={16} />
          <span>Back to workspace</span>
        </Link>
        <p className="body-strong flex items-center gap-100 text-ink-muted">
          <Settings aria-hidden size={16} />
          Settings
        </p>
        {/* SCR-02/SCR-10: the header avatar (presence, do-not-disturb mark, profile menu) stays. */}
        <div className="ml-auto">
          <ProfileMenu />
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col tablet:flex-row">
        <nav
          aria-label="Settings sections"
          className={`shrink-0 border-ink-muted p-400 tablet:w-sidebar tablet:border-r ${onIndex ? "block" : "hidden tablet:block"}`}
        >
          <h2 className="title sr-only">Settings</h2>
          <ul className="flex flex-col gap-100">
            {sections.map(({ slug, label, icon: Icon }) => {
              const current = pathname.startsWith(`${base}/${slug}`);
              return (
                <li key={slug}>
                  <Link
                    href={`${base}/${slug}`}
                    aria-current={current ? "page" : undefined}
                    className="flex h-control items-center gap-200 rounded-md px-200 body text-ink hover:bg-ink-muted/15 aria-[current=page]:body-strong aria-[current=page]:bg-ink-muted/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                  >
                    <Icon aria-hidden size={16} />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main
          className={`min-w-0 flex-1 overflow-y-auto p-400 tablet:p-600 ${onIndex ? "hidden tablet:block" : "block"}`}
        >
          {!onIndex && (
            <Link
              href={base}
              className="mb-300 flex h-control w-fit items-center gap-100 rounded-md px-100 body text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus tablet:hidden"
            >
              <ArrowLeft aria-hidden size={16} />
              Settings
            </Link>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

/** `/settings` on a wide screen opens Profile (Q-S14-18); on a narrow one the list is the page. */
export function WideRedirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) router.replace(to);
  }, [router, to]);
  return null;
}
