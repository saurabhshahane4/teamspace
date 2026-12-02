"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { skeletonFor, type SkeletonKind } from "@/lib/navigation/skeleton-kind";
import { ConversationSkeleton, ListSkeleton, SidebarSkeleton } from "./skeletons";

const LABELS: Record<Exclude<SkeletonKind, "conversation">, string> = {
  activity: "Loading activity",
  unreads: "Loading unreads",
  threads: "Loading threads",
  saved: "Loading saved items",
  search: "Loading search",
  scheduled: "Loading scheduled messages",
};

/** Gives up after this long, so a navigation that never lands doesn't leave the placeholder. */
const GIVE_UP_MS = 20_000;

/**
 * AC-101 · while a link to a conversation or a list view is on its way, the window shows a
 * placeholder shaped like that page (Q-S20-11). It covers the window from the click until the path
 * changes, so the old page never sits there looking current, and nothing is drawn twice: route
 * `loading.tsx` boundaries were tried first and left hidden copies of the pages behind (Next keeps
 * a segment's previous tree), which this avoids.
 */
export function NavigationSkeleton() {
  const pathname = usePathname();
  const [pending, setPending] = useState<{ from: string; kind: SkeletonKind } | null>(null);
  // The new page has arrived: the placeholder goes in the same render.
  if (pending && pending.from !== pathname) setPending(null);

  useEffect(() => {
    // Capture phase: Next's <Link> prevents the default action in its own click handler.
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname)
        return;
      const kind = skeletonFor(url.pathname);
      if (kind) setPending({ from: window.location.pathname, kind });
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  if (!pending) return null;
  return (
    <div data-navigation-skeleton className="absolute inset-0 z-40 flex bg-surface">
      <SidebarSkeleton />
      <div className="flex min-w-0 flex-1 flex-col">
        {pending.kind === "conversation" ? (
          <ConversationSkeleton />
        ) : (
          <ListSkeleton kind={pending.kind} label={LABELS[pending.kind]} />
        )}
      </div>
    </div>
  );
}
