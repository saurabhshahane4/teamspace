// AC-110, AC-112 (ADR-0029) · the phone's four tabs, listed once. The tab bar draws them, the
// frame asks `tabOf()` whether a page is a tab root (tab bar, no app bar) or a pushed screen (app
// bar with Back), and Back goes to the last tab root visited (`recordTab`, `backTarget`).

export type TabId = "home" | "dms" | "activity" | "you";

export interface Tab {
  id: TabId;
  label: string;
}

export const TABS: readonly Tab[] = [
  { id: "home", label: "Home" },
  { id: "dms", label: "DMs" },
  { id: "activity", label: "Activity" },
  { id: "you", label: "You" },
];

/** A tab's address. Each is a page of its own that never redirects (TL-2, TL-15). */
export function tabHref(workspaceId: string, tab: TabId): string {
  return `/w/${workspaceId}/${tab}`;
}

/** The tab whose root `pathname` is, or null for any other page (a pushed screen). */
export function tabOf(pathname: string, workspaceId: string): TabId | null {
  const base = `/w/${workspaceId}/`;
  if (!pathname.startsWith(base)) return null;
  const rest = pathname.slice(base.length).replace(/\/$/, "");
  return TABS.find((tab) => tab.id === rest)?.id ?? null;
}

/** The last tab root visited, per workspace id. */
export type TabVisits = Readonly<Record<string, TabId>>;

/** The tab visits after opening `pathname` (unchanged, the same object, for a pushed screen). */
export function recordTab(visits: TabVisits, pathname: string, workspaceId: string): TabVisits {
  const tab = tabOf(pathname, workspaceId);
  if (!tab || visits[workspaceId] === tab) return visits;
  return { ...visits, [workspaceId]: tab };
}

/** Where Back goes from a pushed screen: the last tab visited here, else Home. */
export function backTarget(visits: TabVisits, workspaceId: string) {
  const tab = visits[workspaceId] ?? "home";
  const label = TABS.find((candidate) => candidate.id === tab)!.label;
  return { tab, href: tabHref(workspaceId, tab), label: `Back to ${label}` };
}
