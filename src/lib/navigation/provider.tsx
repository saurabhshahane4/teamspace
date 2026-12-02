"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import {
  afterLeaving,
  closeTarget,
  conversationHref,
  homeChannelHref,
  NO_VISITS,
  visit,
  type Visits,
} from "./return-to";

// AC-28 · the pages visited in this tab, kept outside React so they outlive the workspace layout
// (switching workspaces) and start empty again on a full page load.
let visits: Visits = NO_VISITS;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => visits;
const publish = (next: Visits) => {
  visits = next;
  for (const listener of listeners) listener();
};
const serverSnapshot = () => NO_VISITS;

type Channel = { id: string; name: string };

/** The channels the person is in, from the workspace layout's sidebar_state read. */
const Channels = createContext<Channel[] | null>(null);

/**
 * Records each page visited and gives the person's channels to useReturnTo. A router.refresh()
 * (as after leaving) re-reads them with the layout.
 */
export function ReturnToProvider({
  channels,
  children,
}: {
  channels: Channel[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  useEffect(() => publish(visit(visits, pathname)), [pathname]);
  return <Channels.Provider value={channels}>{children}</Channels.Provider>;
}

/**
 * Where a page-style dialog's Close (SCR-12), Settings' "Back to workspace" (SCR-15), the rail's
 * Home (AC-82) and leaving a conversation (AC-10, AC-43) go, in one client navigation and never
 * through /w/:id's redirect. `href` is the last conversation opened here, else #general; `close()`
 * goes back when the person came from another page of the app, else to `href`; `leave(id)` opens
 * the next channel, or /w/:id's empty state (rendered there, not redirected) after the last one.
 */
export function useReturnTo(workspaceId: string) {
  const router = useRouter();
  const channels = useContext(Channels) ?? [];
  const home = homeChannelHref(workspaceId, channels);
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return {
    href: conversationHref(current, workspaceId, home),
    close() {
      const target = closeTarget(visits, workspaceId, home);
      if (target.kind === "back") router.back();
      else router.push(target.href);
    },
    leave(conversationId: string) {
      const next = afterLeaving(visits, workspaceId, channels, conversationId);
      publish(next.visits);
      router.push(next.href);
    },
  };
}
