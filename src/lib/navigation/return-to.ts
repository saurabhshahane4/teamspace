// AC-28 (SCR-12) and SCR-15 · where "Close" and "Back to workspace" go. Never /w/:id: that page
// only redirect()s to a channel, and a redirect during a client navigation makes Next.js render
// nothing in the page's place until the channel's server render arrives (a blank screen).

/** The pages visited in this tab since it loaded, as far as closing a dialog needs them. */
export interface Visits {
  /** The page before the current one, or null when the current one was loaded by its address. */
  previous: string | null;
  current: string | null;
  /** The last channel or direct message opened, per workspace id. */
  lastConversation: Readonly<Record<string, string>>;
}

export const NO_VISITS: Visits = { previous: null, current: null, lastConversation: {} };

const CONVERSATION = /^\/w\/([^/]+)\/c\/[^/]+$/;

/** The visits after opening `pathname`. */
export function visit(visits: Visits, pathname: string): Visits {
  if (pathname === visits.current) return visits;
  const conversation = CONVERSATION.exec(pathname);
  return {
    previous: visits.current,
    current: pathname,
    lastConversation: conversation
      ? { ...visits.lastConversation, [conversation[1]]: pathname }
      : visits.lastConversation,
  };
}

/** #general, else the first channel by name; /w/:id (its empty state) when there are none. */
export function homeChannelHref(workspaceId: string, channels: { id: string; name: string }[]) {
  const sorted = [...channels].sort((a, b) => a.name.localeCompare(b.name));
  const home = sorted.find((c) => c.name === "general") ?? sorted[0];
  return home ? `/w/${workspaceId}/c/${home.id}` : `/w/${workspaceId}`;
}

/** The last conversation opened in this workspace, else `home` (homeChannelHref). */
export function conversationHref(visits: Visits, workspaceId: string, home: string) {
  return visits.lastConversation[workspaceId] ?? home;
}

/**
 * AC-10 · after leaving conversation `leftId`: where to go (#general, else the first channel by
 * name, of those still joined; /w/:id's empty state after the last one), and the visits without it.
 */
export function afterLeaving(
  visits: Visits,
  workspaceId: string,
  channels: { id: string; name: string }[],
  leftId: string,
): { href: string; visits: Visits } {
  const left = `/w/${workspaceId}/c/${leftId}`;
  const lastConversation = { ...visits.lastConversation };
  if (lastConversation[workspaceId] === left) delete lastConversation[workspaceId];
  return {
    href: homeChannelHref(
      workspaceId,
      channels.filter((c) => c.id !== leftId),
    ),
    visits: { ...visits, lastConversation },
  };
}

/** Closing a page-style dialog: back where the person came from, else the conversation. */
export function closeTarget(
  visits: Visits,
  workspaceId: string,
  home: string,
): { kind: "back" } | { kind: "push"; href: string } {
  if (visits.previous !== null) return { kind: "back" };
  return { kind: "push", href: conversationHref(visits, workspaceId, home) };
}
