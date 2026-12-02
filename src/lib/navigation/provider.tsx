"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { closeTarget, conversationHref, NO_VISITS, visit, type Visits } from "./return-to";

// AC-28 · the pages visited in this tab, kept outside React so they outlive the workspace layout
// (switching workspaces) and start empty again on a full page load.
let visits: Visits = NO_VISITS;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => visits;
const serverSnapshot = () => NO_VISITS;

/** The workspace's #general (or first channel), from the workspace layout: homeChannelHref. */
const HomeHref = createContext<string | null>(null);

/** Records each page visited and gives the workspace's home channel to useReturnTo. */
export function ReturnToProvider({ home, children }: { home: string; children: ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    visits = visit(visits, pathname);
    for (const listener of listeners) listener();
  }, [pathname]);
  return <HomeHref.Provider value={home}>{children}</HomeHref.Provider>;
}

/**
 * Where a page-style dialog's Close (SCR-12) and Settings' "Back to workspace" (SCR-15) go, in one
 * client navigation. `href` is the last conversation opened here, else #general; `close()` goes
 * back when the person came from another page of the app, else to `href`.
 */
export function useReturnTo(workspaceId: string) {
  const router = useRouter();
  const home = useContext(HomeHref) ?? `/w/${workspaceId}`;
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return {
    href: conversationHref(current, workspaceId, home),
    close() {
      const target = closeTarget(visits, workspaceId, home);
      if (target.kind === "back") router.back();
      else router.push(target.href);
    },
  };
}
