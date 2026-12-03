"use client";

import { AlarmClock, AtSign, CornerDownRight, Loader2, User, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/channel/message-list";
import { NotificationSwitch } from "@/components/notifications/notification-controls";
import { useActivityCounts } from "@/lib/activity/counts";
import { activityHref, activityLine } from "@/lib/activity/href";
import {
  readActivity,
  type ActivityCursor,
  type ActivityItem,
  type ActivityPage,
} from "@/lib/activity/read";
import { useSupabase } from "@/lib/realtime/provider";

const SECONDARY =
  "flex h-control items-center justify-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface ActivityScreenProps {
  workspaceId: string;
  /** The first page, read on the server as the signed-in person; null when it couldn't be read. */
  initial: ActivityPage | null;
  initialFailed: boolean;
}

/**
 * SCR-11 · Activity (AC-51; docs/screens.md SCR-11). Mentions of the person, new direct messages
 * and replies in their threads, newest first, with unread ones marked. Opening one marks it read
 * (`POST /api/activity/read`, sent with `keepalive` so the jump never waits on it) and follows the
 * link to the message (AC-49's jump). The list re-reads under RLS whenever the layout's count says
 * something may have changed (live updates, items read in another tab, someone removed from a
 * private channel); events carry no text. Text is plain: React text nodes only (security rule 7).
 */
export function ActivityScreen({ workspaceId, initial, initialFailed }: ActivityScreenProps) {
  const supabase = useSupabase();
  const counts = useActivityCounts();
  const heading = useRef<HTMLHeadingElement>(null);
  const [items, setItems] = useState<ActivityItem[]>(initial?.items ?? []);
  const [next, setNext] = useState<ActivityCursor | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(initialFailed);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);

  // Re-reads the first page: after a failure (Retry) and whenever the feed may have changed.
  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const page = await readActivity(supabase, workspaceId);
      if (request !== latest.current) return;
      setItems(page.items);
      setNext(page.next);
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [supabase, workspaceId]);

  const version = counts?.version ?? 0;
  const seen = useRef(version);
  useEffect(() => {
    if (version === seen.current) return;
    seen.current = version;
    void reload();
  }, [version, reload]);

  async function showMore() {
    if (!next) return;
    setLoading(true);
    try {
      const page = await readActivity(supabase, workspaceId, next);
      setItems((current) => [...current, ...page.items]);
      setNext(page.next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  function open(item: ActivityItem) {
    setItems((current) =>
      current.map((other) =>
        itemKey(other) === itemKey(item) ? { ...other, unread: false } : other,
      ),
    );
    if (!item.unread) return;
    // Fire and forget: a failure leaves the item unread, and the jump works either way (Q-S11-5).
    // Slice 19 (AC-94): a "Reminder" item is read by its reminder's id.
    void fetch(item.reminderId ? "/api/reminders/read" : "/api/activity/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        item.reminderId ? { reminderIds: [item.reminderId] } : { messageIds: [item.id] },
      ),
      keepalive: true,
    }).catch(() => {});
  }

  const unread = counts?.count ?? items.filter((item) => item.unread).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-400 p-400 max-tablet:pt-[max(var(--space-400),env(safe-area-inset-top,0px))]">
        <div className="flex flex-wrap items-start justify-between gap-300">
          <div className="flex flex-col gap-050">
            {/* AC-114: on a phone Activity is a tab with no app bar, so its title is the large one. */}
            <h1 ref={heading} tabIndex={-1} className="title outline-none max-tablet:hidden">
              Activity
            </h1>
            <h1 tabIndex={-1} className="display outline-none tablet:hidden">
              Activity
            </h1>
            <p role="status" className="small text-ink-muted">
              {unread === 0 ? "Nothing unread" : `${unread >= 100 ? "99+" : unread} unread`}
            </p>
          </div>
          <div className="max-w-sm">
            <NotificationSwitch />
          </div>
        </div>

        {failed && (
          <div className="flex flex-wrap items-center gap-200">
            <p role="alert" className="body text-danger">
              Couldn&apos;t load activity. Try again.
            </p>
            <button
              type="button"
              className={SECONDARY}
              disabled={loading}
              onClick={() => void reload()}
            >
              Retry
            </button>
          </div>
        )}

        {items.length === 0 && loading && !failed && (
          <ol aria-busy="true" aria-label="Loading activity" className="flex flex-col gap-200">
            {[0, 1, 2].map((n) => (
              <li key={n} className="h-12 animate-pulse rounded-md bg-sidebar-hover" />
            ))}
          </ol>
        )}

        {items.length === 0 && !loading && !failed && (
          <div className="flex flex-col gap-100 py-600 text-center">
            <p className="body-strong">You&apos;re all caught up.</p>
            <p className="body text-ink-muted">
              Mentions, direct messages, thread replies and reminders show up here.
            </p>
          </div>
        )}

        {items.length > 0 && (
          <ol aria-label="Activity" className="flex flex-col divide-y divide-ink-muted/30">
            {items.map((item) => (
              <li key={itemKey(item)}>
                <ActivityRow workspaceId={workspaceId} item={item} onOpen={() => open(item)} />
              </li>
            ))}
          </ol>
        )}

        {next && (
          <button
            type="button"
            className={`${SECONDARY} self-start`}
            disabled={loading}
            onClick={() => void showMore()}
          >
            {loading && <Loader2 aria-hidden size={16} className="animate-spin" />}
            Show more
          </button>
        )}
      </div>
    </div>
  );
}

const ICON = { mention: AtSign, dm: User, reply: CornerDownRight, reminder: AlarmClock } as const;

/** A message can be both a mention and a reminder (Slice 19): each is its own row. */
const itemKey = (item: ActivityItem) => item.reminderId ?? item.id;

function ActivityRow({
  workspaceId,
  item,
  onOpen,
}: {
  workspaceId: string;
  item: ActivityItem;
  onOpen: () => void;
}) {
  const conversation = item.channel.kind !== "channel";
  const Icon = item.kind === "dm" && item.channel.kind === "group_dm" ? Users : ICON[item.kind];
  const where = conversation ? item.channel.label : `#${item.channel.label}`;
  const line = activityLine({
    kind: item.kind,
    author: item.author?.displayName ?? null,
    where,
    conversation,
    group: item.channel.kind === "group_dm",
  });
  return (
    <Link
      href={activityHref(workspaceId, {
        channelId: item.channelId,
        id: item.id,
        parentId: item.parentId,
      })}
      data-activity-item
      data-unread={item.unread ? "true" : undefined}
      onClick={onOpen}
      className="flex items-start gap-300 px-200 py-300 hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
    >
      <Avatar
        name={item.author?.displayName ?? "?"}
        color={item.author?.avatarColor ?? 1}
        person={item.author?.id}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-050">
        <span className="flex items-center gap-150">
          <Icon aria-hidden size={14} className="shrink-0 text-ink-muted" />
          <span className={`truncate ${item.unread ? "body-strong" : "body"}`}>{line}</span>
        </span>
        <span className="body line-clamp-2 break-words text-ink-muted">{item.excerpt}</span>
        <time dateTime={item.createdAt} suppressHydrationWarning className="small text-ink-muted">
          {new Date(item.createdAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </time>
      </span>
      {item.unread && (
        <span className="mt-100 shrink-0">
          <span aria-hidden className="block size-200 rounded-pill bg-accent" />
          <span className="sr-only">Unread</span>
        </span>
      )}
    </Link>
  );
}
