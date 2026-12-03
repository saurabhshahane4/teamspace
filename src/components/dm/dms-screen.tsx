"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/channel/message-list";
import { MentionBadge } from "@/lib/mentions/counts";
import { useMutes } from "@/lib/notifications/mutes";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";
import { matchesFilter, previewLine, shortWhen } from "@/lib/sidebar/dms-tab";
import { readDmPreviews, type LastMessage } from "@/lib/sidebar/previews";
import { readDms, type SidebarDm } from "@/lib/sidebar/read";
import { formatUnread } from "@/lib/unreads";
import { useUnreadCounts } from "@/lib/unreads/counts";
import { NewMessageButton } from "./new-message";

export interface DmRow extends SidebarDm {
  last: LastMessage | null;
}

/** The person's events that can change the list: a new message, a read, a membership change. */
const RELOAD_ON = new Set(["dm.message.created", "read_state.updated", "membership.changed"]);

/**
 * SCR-24 · the DMs tab (AC-113, ADR-0029). The person's direct messages and group conversations,
 * newest activity first, each with avatar and presence, names, the last message's time and a
 * one-line preview, and the live unread and mention counts. "Find a DM" filters by name; New
 * message opens the new-message dialog (AC-42). The first list is read on the server as the person;
 * events (ids only) make it re-read the same way in the browser (`dm_state` and the embedded
 * preview read, both under RLS). Text is React text, never HTML (security rule 7).
 */
export function DmsScreen({
  workspaceId,
  viewerId,
  viewerName,
  initial,
}: {
  workspaceId: string;
  viewerId: string;
  viewerName: string;
  initial: DmRow[];
}) {
  const supabase = useSupabase();
  const [rows, setRows] = useState(initial);
  const [query, setQuery] = useState("");
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const dms = await readDms(supabase, workspaceId);
      const previews = await readDmPreviews(
        supabase,
        dms.map((dm) => dm.id),
      );
      if (request !== latest.current) return;
      setRows(dms.map((dm) => ({ ...dm, last: previews[dm.id] ?? null })));
    } catch {
      // Keep what is on screen; the next event or visit reads again.
    }
  }, [supabase, workspaceId]);

  // AC-113: the list re-reads whenever the tab is shown. Back restores this page from the router's
  // cache (or the browser's back-forward cache) with the props it had then, and the person's own
  // message sends them no event, so the first paint can be stale: read again on mount, when the
  // page is shown from the back-forward cache, when the browser tab becomes visible, and when a
  // server re-render (router.refresh) brings new props.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible") void reload();
    };
    // After this render, not inside it (the read sets state when it lands).
    const first = setTimeout(onShow, 0);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [initial, reload]);

  useUserEvents((event) => {
    if (!RELOAD_ON.has(event)) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void reload(), 250);
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const shown = useMemo(() => rows.filter((row) => matchesFilter(row.title, query)), [rows, query]);

  return (
    <main data-dms className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col">
        <header className="flex flex-col gap-300 px-400 pt-400 pb-300 max-tablet:pt-[max(var(--space-400),env(safe-area-inset-top,0px))]">
          <div className="flex items-center gap-200">
            <h1 className="display min-w-0 flex-1 truncate">Direct messages</h1>
            <NewMessageButton workspaceId={workspaceId} variant="header" />
          </div>
          <label className="flex h-touch items-center gap-200 rounded-xl bg-surface-subtle px-300 text-ink-muted focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-focus">
            <Search aria-hidden size={18} className="shrink-0" />
            <span className="sr-only">Find a DM</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a DM"
              className="min-w-0 flex-1 bg-transparent body text-ink outline-none placeholder:text-ink-muted"
            />
          </label>
        </header>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-300 px-400 py-1000 text-center">
            <p className="body-strong">No direct messages yet</p>
            <p className="body text-ink-muted">Start a conversation with one person or a group.</p>
            <NewMessageButton workspaceId={workspaceId} variant="header" />
          </div>
        ) : shown.length === 0 ? (
          <p role="status" className="px-400 py-600 text-center body text-ink-muted">
            No conversations match
          </p>
        ) : (
          <ul aria-label="Direct messages" className="flex flex-col pb-400">
            {shown.map((row) => (
              <li key={row.id}>
                <DmRowLink
                  workspaceId={workspaceId}
                  viewerId={viewerId}
                  viewerName={viewerName}
                  row={row}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}

function DmRowLink({
  workspaceId,
  viewerId,
  viewerName,
  row,
}: {
  workspaceId: string;
  viewerId: string;
  viewerName: string;
  row: DmRow;
}) {
  const live = useUnreadCounts();
  // AC-53: a muted conversation isn't bold and shows no unread count; its mention badge stays.
  const muted = useMutes()?.isMuted(row.id) ?? false;
  const unread = muted ? 0 : (live?.counts[row.id]?.count ?? row.unreadCount);
  const names = useMemo(
    () =>
      new Map([
        [viewerId, viewerName],
        ...row.participants.map((person) => [person.id, person.displayName] as const),
      ]),
    [row.participants, viewerId, viewerName],
  );
  const group = row.kind === "group_dm";
  const preview = previewLine(
    row.last ? { body: row.last.body, authorId: row.last.authorId, viewerId, group, names } : null,
  );
  const other = row.participants[0];
  const guest = !group && other?.role === "guest";
  return (
    <Link
      href={`/w/${workspaceId}/c/${row.id}`}
      data-dm-row
      data-unread={unread > 0 || undefined}
      className="flex items-center gap-300 px-400 py-200 hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
    >
      <DmFace row={row} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline justify-between gap-200">
          <span className={`min-w-0 truncate ${unread > 0 ? "body-strong" : "body"}`}>
            {row.title || "Just you"}
            {group && <span className="sr-only"> (group)</span>}
            {guest && (
              <span className="ml-150 rounded-sm border border-ink-muted/30 px-100 caption font-semibold text-ink-muted">
                Guest
              </span>
            )}
          </span>
          {row.last && (
            <time
              dateTime={row.last.createdAt}
              suppressHydrationWarning
              className={`shrink-0 small ${unread > 0 ? "font-semibold text-accent" : "text-ink-muted"}`}
            >
              {shortWhen(new Date(row.last.createdAt), new Date())}
            </time>
          )}
        </span>
        <span className="flex items-center justify-between gap-200">
          <span
            data-dm-preview
            className={`min-w-0 truncate small ${unread > 0 ? "text-ink" : "text-ink-muted"}`}
          >
            {preview ?? "No messages yet"}
          </span>
          {unread > 0 && (
            <span
              data-unread-badge
              className="shrink-0 rounded-pill bg-badge-bg px-150 small font-semibold text-badge-text"
            >
              {formatUnread(unread)}
              <span className="sr-only"> unread</span>
            </span>
          )}
          <MentionBadge channelId={row.id} initial={row.mentionCount} />
        </span>
      </span>
    </Link>
  );
}

/** One person: their avatar with presence. A group: the first person's avatar and its size. */
function DmFace({ row }: { row: DmRow }) {
  const [first] = row.participants;
  if (!first)
    return <span aria-hidden className="size-avatar shrink-0 rounded-md bg-ink-muted/20" />;
  if (row.kind !== "group_dm") {
    return <Avatar name={first.displayName} color={first.avatarColor} userId={first.id} />;
  }
  return (
    <span aria-hidden className="relative flex shrink-0">
      <Avatar name={first.displayName} color={first.avatarColor} person={first.id} />
      <span className="absolute -right-100 -bottom-100 flex min-w-[20px] items-center justify-center rounded-pill border-2 border-surface bg-surface-subtle px-050 micro text-ink">
        {row.participants.length + 1}
      </span>
    </span>
  );
}
