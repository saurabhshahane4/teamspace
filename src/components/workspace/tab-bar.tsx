"use client";

import { Bell, CircleUser, Home, MessageSquare, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { formatCount } from "@/lib/activity/href";
import { useActivityCounts } from "@/lib/activity/counts";
import { keyboardOpen, TOUCH_QUERY } from "@/lib/device/pointer";
import { tabHref, tabOf, TABS, type TabId } from "@/lib/navigation/tabs";
import { useDmTabCount } from "./rail-marks";

const ICONS: Record<TabId, LucideIcon> = {
  home: Home,
  dms: MessageSquare,
  activity: Bell,
  you: CircleUser,
};

/** What each tab's count counts, for a screen reader. */
const COUNTED: Partial<Record<TabId, string>> = {
  dms: "unread direct messages",
  activity: "unread activity",
};

/** AC-112: true while a text field has focus on a touch screen (the on-screen keyboard is open). */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const update = () =>
      setOpen(
        keyboardOpen(
          window.matchMedia(TOUCH_QUERY).matches,
          document.activeElement as HTMLElement | null,
        ),
      );
    // focusout fires before the next element has focus: look once focus has settled.
    const later = () => queueMicrotask(update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return open;
}

/**
 * AC-110 (SCR-22, ADR-0029) · the phone's tab bar, below `tablet` on the four tab roots: Home, DMs,
 * Activity and You, icon over label, the current one marked and highlighted. DMs carries the unread
 * direct-message count (TL-10), Activity the unread Activity count (AC-51). Padded by the home
 * indicator (AC-109) and hidden while the on-screen keyboard is open (AC-112). Pushed screens show
 * the app bar's Back instead.
 */
export function TabBar({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const current = tabOf(pathname, workspaceId);
  const dmCount = useDmTabCount();
  const activityCount = useActivityCounts()?.count ?? 0;
  const keyboard = useKeyboardOpen();
  if (!current || keyboard) return null;
  const counts: Partial<Record<TabId, number>> = { dms: dmCount, activity: activityCount };
  return (
    <nav
      aria-label="Tabs"
      data-tab-bar
      className="shrink-0 border-t border-ink-muted/30 bg-surface pr-safe pb-safe pl-safe tablet:hidden"
    >
      <ul className="grid grid-cols-4 px-200 pt-100 pb-100">
        {TABS.map((tab) => {
          const Icon = ICONS[tab.id];
          const active = tab.id === current;
          const count = counts[tab.id] ?? 0;
          return (
            <li key={tab.id} className="flex justify-center">
              <Link
                href={tabHref(workspaceId, tab.id)}
                aria-current={active ? "page" : undefined}
                data-tab={tab.id}
                className="group flex w-full flex-col items-center gap-050 rounded-lg py-100 caption text-ink-muted aria-[current=page]:font-semibold aria-[current=page]:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                <span className="relative flex h-control-sm w-[56px] items-center justify-center rounded-pill group-aria-[current=page]:bg-sidebar-active-bg group-aria-[current=page]:text-sidebar-active-text">
                  <Icon aria-hidden size={22} />
                  {count > 0 && (
                    <span
                      aria-hidden
                      data-tab-mark
                      className="absolute -top-050 right-100 flex min-w-[18px] items-center justify-center rounded-pill bg-danger px-100 micro text-on-danger"
                    >
                      {formatCount(count)}
                    </span>
                  )}
                </span>
                {tab.label}
                {count > 0 && (
                  <span className="sr-only">
                    , {count} {COUNTED[tab.id]}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
