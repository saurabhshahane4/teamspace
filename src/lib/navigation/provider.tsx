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
import { backTarget, recordTab, type TabVisits } from "./tabs";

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

// AC-112 (ADR-0029) · the last phone tab visited per workspace, for Back on a pushed screen. Kept
// beside the visits, outside React, for the same reasons.
let tabVisits: TabVisits = {};
const tabListeners = new Set<() => void>();
const subscribeTabs = (listener: () => void) => {
  tabListeners.add(listener);
  return () => tabListeners.delete(listener);
};
const tabSnapshot = () => tabVisits;
const NO_TABS: TabVisits = {};
const tabServerSnapshot = () => NO_TABS;
const WORKSPACE_PATH = /^\/w\/([^/]+)\//;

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
  useEffect(() => {
    publish(visit(visits, pathname));
    const workspaceId = WORKSPACE_PATH.exec(pathname)?.[1];
    if (!workspaceId) return;
    const next = recordTab(tabVisits, pathname, workspaceId);
    if (next === tabVisits) return;
    tabVisits = next;
    for (const listener of tabListeners) listener();
  }, [pathname]);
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

/**
 * AC-112 (ADR-0029) · Back on a phone's pushed screen: the last tab root visited in this workspace
 * (Home when none). When that tab is the page just before this one, Back is the browser's back, so
 * a round trip doesn't grow the history; otherwise it opens the tab.
 */
export function useBackToTab(workspaceId: string) {
  const router = useRouter();
  const tabs = useSyncExternalStore(subscribeTabs, tabSnapshot, tabServerSnapshot);
  const target = backTarget(tabs, workspaceId);
  return {
    ...target,
    go() {
      if (visits.previous === target.href) router.back();
      else router.push(target.href);
    },
  };
}
