"use client";

import { Loader2, Moon, Pin } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ProfileAvatar, ProfileButton } from "@/components/profile/profile-card";
import { StatusMark } from "@/components/profile/status-mark";
import { useAvatarUrl } from "@/lib/profile/avatars";
import { DeactivatedMark } from "@/lib/profile/deactivated";
import { conversationLabel } from "@/lib/channels/label";
import type { ChannelKind } from "@/lib/contracts/channels";
import { useThreadFollows } from "@/lib/catch-up/follows";
import { useMarks } from "@/lib/marks/context";
import type { Row } from "@/lib/messages/apply";
import { layoutMessages, type LayoutItem } from "@/lib/messages/layout";
import { systemLine } from "@/lib/messages/system";
import { useReaderZone, useTimeFormat, useToday } from "@/lib/profile/reader-zone";
import { usePresence } from "@/lib/presence/provider";
import type { TopicStatus } from "@/lib/realtime/provider";
import { useMentionView } from "./mentions";
import { useReactions } from "@/lib/reactions/provider";
import { AttachmentList } from "./attachments";
import { MessageBody } from "./message-body";
import { MessageActionBar } from "./message-actions";
import { MessageReactions } from "./reactions";
import { canMarkUnreadRow } from "./mark-unread-action";
import { canFollowRow } from "./thread-follow-action";
import { RemindMe } from "./remind-action";

export type { Row } from "@/lib/messages/apply";

interface MessageListProps {
  channelName: string;
  /** A direct message is named by its people, not "#name" (SCR-09). */
  kind?: ChannelKind;
  rows: Row[];
  /** The `channel:{id}` subscription status, exposed as `data-realtime` for tests. */
  live: TopicStatus;
  viewerId: string;
  /** False once the first message of the channel is loaded (AC-19). */
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  /** The message being edited inline (AC-18); the screen owns it so ↑ can start one (AC-63). */
  editing: string | null;
  onEditingChange: (id: string | null) => void;
  /** Saves an edit; resolves to an error message, or null when saved (AC-18). */
  onEdit: (id: string, body: string) => Promise<string | null>;
  onDelete: (id: string) => Promise<void>;
  /** Resends a "Not sent" row with its clientMsgId (AC-31). */
  onRetry: (row: Row) => void;
  /** Opens a message's thread (SCR-05, AC-20). */
  onOpenThread: (id: string) => void;
  /**
   * The first message after the visit's starting last_read_seq: the "New messages" line goes
   * above it, and the list opens there (AC-27). null when the visit started with nothing unread.
   */
  firstUnreadId?: string | null;
  /**
   * Opened from a search result (AC-49): the list scrolls this message into the middle once, and
   * `markTarget` highlights it (`data-search-target`) for the visit.
   */
  targetId?: string | null;
  markTarget?: boolean;
  /** More messages after the loaded ones (opened at the first unread; AC-27). */
  hasNewer?: boolean;
  loadingNewer?: boolean;
  onLoadNewer?: () => void;
  /** Whether the end of the list (the newest message) is in view (hld §4.6). */
  onAtBottom?: (atBottom: boolean) => void;
}

/**
 * The channel's messages, oldest first (SCR-04, AC-17). An observer at the top loads older pages
 * and keeps the scroll position (AC-19); one at the end reports whether the newest message is in
 * view and loads newer pages after opening at the first unread (AC-27). Own messages get Edit and
 * Delete (AC-18).
 */
export function MessageList(props: MessageListProps) {
  const { channelName, rows, live, viewerId, hasOlder, loadingOlder, onLoadOlder } = props;
  const { kind = "channel" } = props;
  const { firstUnreadId = null, hasNewer = false, loadingNewer = false } = props;
  const { targetId = null, markTarget = false } = props;
  const scroller = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const previous = useRef<{ first?: string; last?: string; height: number; hasNewer: boolean }>({
    height: 0,
    hasNewer: false,
  });
  /** Opens at the "New messages" line once, when the visit started with unreads (AC-27). */
  const anchored = useRef(firstUnreadId === null && targetId === null);
  const { editing, onEditingChange: setEditing } = props;
  const [confirming, setConfirming] = useState<Row | null>(null);
  // AC-78, AC-79: groups and day dividers, in the reader's time zone (AC-59).
  const items = useMessageLayout(rows, firstUnreadId);

  // Older page prepended: keep the reader's place. New message at the end: follow it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const first = rows[0]?.id;
    const last = rows.at(-1)?.id;
    const was = previous.current;
    const line = el.querySelector<HTMLElement>("[data-new-messages]");
    const found =
      targetId !== null
        ? el.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(targetId)}"]`)
        : null;
    if (!anchored.current && found) {
      // AC-49: the message a search result pointed at sits in the middle of the list.
      anchored.current = true;
      const box = found.getBoundingClientRect();
      const outer = el.getBoundingClientRect();
      el.scrollTop += box.top - outer.top - Math.max(0, (el.clientHeight - box.height) / 2);
    } else if (!anchored.current && line) {
      anchored.current = true;
      el.scrollTop += line.getBoundingClientRect().top - el.getBoundingClientRect().top;
    } else if (was.first && first !== was.first && rows.some((row) => row.id === was.first)) {
      el.scrollTop += el.scrollHeight - was.height;
    } else if (last !== was.last && !was.hasNewer) {
      // A newer page appended below the reader (hasNewer) keeps their place.
      el.scrollTop = el.scrollHeight;
    }
    previous.current = { first, last, height: el.scrollHeight, hasNewer };
  }, [rows, hasNewer, targetId]);

  const load = useRef(onLoadOlder);
  useEffect(() => {
    load.current = onLoadOlder;
  });

  useEffect(() => {
    const el = scroller.current;
    const sentinel = top.current;
    if (!el || !sentinel || !hasOlder || loadingOlder) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load.current();
      },
      { root: el },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasOlder, loadingOlder]);

  const newer = useRef(props.onLoadNewer);
  const atBottom = useRef(props.onAtBottom);
  useEffect(() => {
    newer.current = props.onLoadNewer;
    atBottom.current = props.onAtBottom;
  });

  useEffect(() => {
    const el = scroller.current;
    const sentinel = bottom.current;
    if (!el || !sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const inView = entries.some((entry) => entry.isIntersecting);
        atBottom.current?.(inView);
        if (inView && hasNewer && !loadingNewer) newer.current?.();
      },
      { root: el },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNewer, loadingNewer]);

  return (
    <section
      ref={scroller}
      aria-label={`Messages in ${conversationLabel(kind, channelName)}`}
      aria-busy={loadingOlder}
      data-realtime={live}
      className="flex-1 overflow-y-auto"
    >
      <div ref={top} aria-hidden className="h-px" />
      {loadingOlder && (
        <p role="status" className="flex justify-center p-200 text-ink-muted">
          <Loader2 aria-hidden size={16} className="animate-spin" />
          <span className="sr-only">Loading older messages</span>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="p-400 text-ink-muted">No messages yet. Start the conversation.</p>
      ) : (
        <ol data-message-list className="flex flex-col px-400 pb-400">
          {items.map((item) =>
            item.type === "day" ? (
              <DateDivider key={`day:${item.key}`} item={item} />
            ) : item.type === "new-messages" ? (
              <NewMessagesDivider key="new-messages" />
            ) : (
              <MessageRow
                key={item.row.clientMsgId ?? item.row.id}
                row={item.row}
                grouped={item.grouped}
                firstUnread={item.row.id === firstUnreadId}
                searchTarget={markTarget && item.row.id === targetId}
                own={item.row.author.id === viewerId && item.row.status === undefined}
                editing={editing === item.row.id}
                onStartEdit={() => setEditing(item.row.id)}
                onEndEdit={() => setEditing(null)}
                onSave={(body) => props.onEdit(item.row.id, body)}
                onAskDelete={() => setConfirming(item.row)}
                onRetry={() => props.onRetry(item.row)}
                onOpenThread={() => props.onOpenThread(item.row.id)}
              />
            ),
          )}
        </ol>
      )}
      {loadingNewer && (
        <p role="status" className="flex justify-center p-200 text-ink-muted">
          <Loader2 aria-hidden size={16} className="animate-spin" />
          <span className="sr-only">Loading newer messages</span>
        </p>
      )}
      <div ref={bottom} aria-hidden className="h-px" />
      <DeleteDialog
        row={confirming}
        onClose={() => setConfirming(null)}
        onConfirm={async (row) => {
          setConfirming(null);
          await props.onDelete(row.id);
        }}
      />
    </section>
  );
}

/** AC-78, AC-79: the rows laid out for the reader's zone and day; shared with the thread panel. */
export function useMessageLayout(rows: readonly Row[], firstUnreadId: string | null = null) {
  const zone = useReaderZone();
  const now = useToday(zone);
  return useMemo(
    () => layoutMessages(rows, { zone, now, firstUnreadId }),
    [rows, zone, now, firstUnreadId],
  );
}

/**
 * AC-79 · a date divider: a rule with the day's name in a pill. It sticks to the top of the list
 * while its day is the one at the top; the next day's divider then slides over it.
 */
export function DateDivider({ item }: { item: Extract<LayoutItem, { type: "day" }> }) {
  return (
    <li
      data-date-divider={item.key}
      className="sticky top-0 z-10 mt-300 flex items-center gap-200 bg-surface py-100"
    >
      <span aria-hidden className="h-px flex-1 bg-ink-muted/30" />
      <time
        dateTime={item.key}
        suppressHydrationWarning
        className="small rounded-pill border border-ink-muted/30 bg-surface px-300 py-050 text-ink"
      >
        {item.label}
      </time>
      <span aria-hidden className="h-px flex-1 bg-ink-muted/30" />
    </li>
  );
}

/** handoff NewMessagesDivider: above the first unread, for the whole visit (AC-27). */
function NewMessagesDivider() {
  return (
    <li data-new-messages className="mt-300 flex items-center gap-200 small text-danger">
      <span aria-hidden className="h-px flex-1 bg-danger" />
      New messages
      <span aria-hidden className="h-px flex-1 bg-danger" />
    </li>
  );
}

const AVATAR_BG = [
  "bg-avatar-1",
  "bg-avatar-2",
  "bg-avatar-3",
  "bg-avatar-4",
  "bg-avatar-5",
  "bg-avatar-6",
] as const;

const AVATAR_PX = 36;

/** `avatar-1`–`avatar-6` by the profile's avatarColor, or the person's picture (handoff §2 Avatar, AC-66). */
export function Avatar({
  name,
  color,
  userId,
  person,
}: {
  name: string;
  color: number;
  /** Adds the presence dot and the do-not-disturb moon for this person. */
  userId?: string;
  /** Whose picture to show when it isn't `userId` (a list that shows no presence). AC-66. */
  person?: string;
}) {
  const url = useAvatarUrl(person ?? userId);
  // A picture that fails to load falls back to the initials, for as long as this URL is the one.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
  const bg = AVATAR_BG[(((color - 1) % 6) + 6) % 6];
  const face =
    url && brokenUrl !== url ? (
      // AC-66: the picture is behind /api/avatars, which redirects to a short-lived signed link;
      // next/image can't optimise that, and it is a 256 px square already.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        aria-hidden
        alt=""
        data-avatar
        data-avatar-picture
        src={url}
        width={AVATAR_PX}
        height={AVATAR_PX}
        onError={() => setBrokenUrl(url)}
        className="size-avatar shrink-0 rounded-md object-cover"
      />
    ) : (
      <span
        aria-hidden
        data-avatar
        className={`flex size-avatar shrink-0 items-center justify-center rounded-md body-strong text-sidebar-strong ${bg}`}
      >
        {initials}
      </span>
    );
  if (!userId) return face;
  return (
    <span className="relative flex shrink-0 self-start">
      {face}
      <PresenceDot userId={userId} />
      <DndMark userId={userId} />
    </span>
  );
}

/**
 * AC-54: a small moon at the avatar's bottom left while the person is in do not disturb, for anyone
 * who can read their profile (the rows are read under RLS). Its name doesn't rely on the icon.
 */
export function DndMark({ userId }: { userId: string }) {
  const presence = usePresence();
  if (!presence?.dndOf(userId)) return null;
  return (
    <span
      role="img"
      aria-label="Do not disturb"
      data-dnd
      className="absolute -bottom-050 -left-050 flex size-300 items-center justify-center rounded-pill border-2 border-surface bg-surface text-ink-muted"
    >
      <Moon aria-hidden size={8} />
    </span>
  );
}

const PRESENCE_LABEL = { online: "online", away: "away", none: "status unknown" } as const;
const PRESENCE_LOOK = {
  online: "bg-accent",
  // handoff §2 Avatar: away is a hollow ring, so presence doesn't rely on colour.
  away: "bg-surface ring-2 ring-inset ring-ink-muted",
  none: "bg-ink-muted opacity-50",
} as const;

/**
 * AC-24: online or away from workspace presence; greyed while this tab's connection is down
 * (J-12 X3). Nothing outside a PresenceProvider.
 */
export function PresenceDot({ userId }: { userId: string }) {
  const presence = usePresence();
  if (!presence) return null;
  const look = presence.statusOf(userId);
  return (
    <span
      role="img"
      aria-label={PRESENCE_LABEL[look]}
      data-presence={look}
      className={`absolute -right-050 -bottom-050 size-300 rounded-pill border-2 border-surface ${PRESENCE_LOOK[look]}`}
    />
  );
}

interface MessageRowProps {
  row: Row;
  /** AC-78: a later message of a group: no avatar or name; the time shows in the gutter on hover. */
  grouped?: boolean;
  /** The first message after the visit's last_read_seq (AC-27), marked for tests and styling. */
  firstUnread?: boolean;
  /** The message a search result opened (AC-49): highlighted, and marked for tests. */
  searchTarget?: boolean;
  own: boolean;
  editing: boolean;
  onStartEdit: () => void;
  onEndEdit: () => void;
  onSave: (body: string) => Promise<string | null>;
  onAskDelete: () => void;
  onRetry: () => void;
  /** "Reply in thread" and the reply summary (SCR-04, AC-20); absent inside a thread. */
  onOpenThread?: () => void;
}

/** One message (handoff §2 MessageRow): used by the channel list and the thread panel. */
export function MessageRow({ row, own, editing, grouped = false, ...actions }: MessageRowProps) {
  // AC-64: a line the server posted (the topic changed): no avatar, no actions, nothing to edit.
  if (row.kind === "system" && row.system) return <SystemLine row={row} />;
  // AC-36: a deleted message is only listed while it has replies, as a placeholder.
  if (row.deleted)
    return (
      <li
        data-message-id={row.id}
        data-first-unread={actions.firstUnread || undefined}
        data-search-target={actions.searchTarget || undefined}
        data-group-start
        className={`flex gap-200 ${actions.searchTarget ? TARGET_LOOK : ""}`}
      >
        <span aria-hidden className="size-avatar shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="body italic text-ink-muted">This message was deleted.</p>
          <ReplySummary row={row} onOpen={actions.onOpenThread} />
        </div>
      </li>
    );
  return <LiveRow row={row} own={own} editing={editing} grouped={grouped} {...actions} />;
}

/**
 * AC-64 · "Priya set the topic to “…”": a centred, muted line of text. The name opens the profile
 * card; the rest is plain text, never HTML (security rule 7). No hover actions, no thread.
 */
function SystemLine({ row }: { row: Row }) {
  const time = useTimeFormat();
  const who = row.author.displayName || "Someone";
  const sentence = systemLine(row.author.displayName, row.system!);
  return (
    <li
      data-message-id={row.id}
      data-system-line
      data-group-start
      className="small flex flex-wrap items-baseline justify-center gap-x-100 text-center text-ink-muted"
    >
      <span className="min-w-0 break-words">
        {row.author.displayName ? (
          <ProfileButton userId={row.author.id} name={who} className="text-ink" />
        ) : (
          who
        )}
        {sentence.startsWith(who) ? sentence.slice(who.length) : ` ${sentence}`}
      </span>
      <time dateTime={row.createdAt} suppressHydrationWarning>
        {time(row.createdAt)}
      </time>
    </li>
  );
}

/** A message opened from a search result: the mention tint plus an outline, so it isn't colour alone. */
const TARGET_LOOK = "-mx-200 rounded-md bg-mention-me-bg px-200 py-100 outline-2 outline-focus";

function LiveRow({
  row,
  own,
  editing,
  grouped = false,
  firstUnread,
  searchTarget,
  ...actions
}: MessageRowProps) {
  const time = useTimeFormat();
  const settled = row.status === undefined;
  const canReply = Boolean(actions.onOpenThread) && settled;
  // AC-46: anyone who can post here may react; previewers only see the chips.
  const canReact = Boolean(useReactions()?.canReact) && settled;
  // AC-60, AC-61: pin (top-level messages, by anyone who can post) and save (anyone who can read it).
  const marks = useMarks();
  const canPin = Boolean(marks?.canPin) && settled && row.parentId === null;
  const canSave = Boolean(marks) && settled;
  // Slice 19 (AC-94): the More menu's "Remind me about this" opens the reminder dialog.
  const [reminding, setReminding] = useState(false);
  const pinned = marks?.pinned.has(row.id) ?? false;
  const saved = marks?.saved.has(row.id) ?? false;
  // AC-90, AC-88 (Slice 18): follow state and Mark unread for the More menu.
  const follows = useThreadFollows();
  const following = follows?.followed.has(row.id) ?? false;
  // AC-22: "mentions you" while the mention was unseen when the visit started (Q-S5-4); the
  // row reports itself seen once it is on screen (AC-23).
  const view = useMentionView();
  const mentionsYou =
    settled && view !== null && row.mentions.includes(view.viewerId) && view.isHighlighted(row.id);
  const element = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!mentionsYou || !view || !element.current) return;
    return view.observe(element.current, row.id);
  }, [mentionsYou, view, row.id]);
  const stamp = (
    <time dateTime={row.createdAt} className="small text-ink-muted" suppressHydrationWarning>
      {time(row.createdAt)}
    </time>
  );
  const pinMark = pinned && (
    <span className="flex items-center self-center text-ink-muted">
      <Pin aria-hidden size={12} />
      <span className="sr-only">Pinned</span>
    </span>
  );
  return (
    <li
      ref={element}
      data-message-id={row.id}
      data-first-unread={firstUnread || undefined}
      data-mentions-you={mentionsYou || undefined}
      data-search-target={searchTarget || undefined}
      data-group-start={grouped ? undefined : true}
      data-grouped={grouped || undefined}
      className={`group relative flex gap-200 rounded-md hover:bg-ink-muted/5 focus-within:bg-ink-muted/5 max-tablet:grid max-tablet:grid-cols-[auto_1fr] ${row.status === "sending" ? "opacity-70" : ""} ${searchTarget ? TARGET_LOOK : mentionsYou ? "-mx-200 bg-mention-me-bg px-200 py-100" : ""}`}
    >
      {grouped ? (
        // AC-78: the gutter keeps the avatar's width; the time shows there on hover or focus.
        <span
          data-gutter-time
          className="flex w-avatar shrink-0 justify-end pt-050 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <time
            dateTime={row.createdAt}
            className="caption whitespace-nowrap text-ink-muted"
            suppressHydrationWarning
          >
            {time(row.createdAt)}
          </time>
        </span>
      ) : (
        <ProfileAvatar userId={row.author.id} name={row.author.displayName}>
          <Avatar
            name={row.author.displayName}
            color={row.author.avatarColor}
            userId={row.author.id}
          />
        </ProfileAvatar>
      )}
      <div className="min-w-0 flex-1">
        {grouped ? (
          // Screen readers still hear who wrote it; the name isn't shown again (AC-78).
          <span className="sr-only">{`${row.author.displayName || "Someone"}, `}</span>
        ) : (
          <div className="flex items-baseline gap-200">
            <ProfileButton
              userId={row.author.id}
              name={row.author.displayName}
              className="body-strong"
            />
            <DeactivatedMark userId={row.author.id} />
            <StatusMark userId={row.author.id} />
            {pinMark}
            {stamp}
            {row.status === "failed" && (
              <>
                <span className="small text-danger">Not sent</span>
                <button
                  type="button"
                  onClick={actions.onRetry}
                  className="small text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  Retry
                </button>
              </>
            )}
          </div>
        )}
        {editing ? (
          <InlineEditor initial={row.body} onSave={actions.onSave} onDone={actions.onEndEdit} />
        ) : (
          // The formatting subset as React elements: bodies are never rendered as HTML (security rule 7).
          <div className="body flex flex-col gap-100 break-words">
            {mentionsYou && <span className="sr-only">Mentions you. </span>}
            {searchTarget && <span className="sr-only">Search result. </span>}
            {grouped && pinMark}
            {row.body !== "" && (
              <MessageBody
                body={row.body}
                suffix={
                  row.editedAt ? <span className="small text-ink-muted"> (edited)</span> : undefined
                }
              />
            )}
            <AttachmentList files={row.attachments} sending={row.status !== undefined} />
          </div>
        )}
        {settled && !editing && <MessageReactions messageId={row.id} />}
        <ReplySummary row={row} onOpen={actions.onOpenThread} />
      </div>
      {!editing && (
        <MessageActionBar
          canReact={canReact}
          context={{
            row,
            own,
            canReply,
            canPin,
            pinned,
            canSave,
            saved,
            settled,
            openThread: () => actions.onOpenThread?.(),
            togglePin: () => marks?.change("pin", row.id, !pinned),
            toggleSave: () => marks?.change("saved", row.id, !saved),
            copyLink: () => {},
            startEdit: actions.onStartEdit,
            askDelete: actions.onAskDelete,
            // Slice 18 (AC-90, AC-88): Follow thread and Mark unread, from ThreadFollowsProvider.
            canFollow: follows ? canFollowRow(row, follows.followed) : false,
            following,
            toggleFollow: () => void follows?.setFollowing(row.id, !following),
            canMarkUnread: follows ? canMarkUnreadRow(row, follows.canMarkUnread) : false,
            markUnread: () => void follows?.markUnread(row.id),
            // Slice 19 (AC-94): anyone who can read it, as Save.
            canRemind: canSave,
            remindMe: () => setReminding(true),
          }}
        />
      )}
      {canSave && (
        <RemindMe messageId={row.id} open={reminding} onClose={() => setReminding(false)} />
      )}
    </li>
  );
}
/** "n replies" under a parent (SCR-04, AC-20); opens the thread. */
function ReplySummary({ row, onOpen }: { row: Row; onOpen?: () => void }) {
  if (!onOpen || row.replyCount === 0) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="small mt-100 rounded-sm text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
    >
      {row.replyCount} {row.replyCount === 1 ? "reply" : "replies"}
    </button>
  );
}

/** SCR-04 "Editing": Enter saves, Shift+Enter adds a line, Esc cancels (AC-18). */
function InlineEditor({
  initial,
  onSave,
  onDone,
}: {
  initial: string;
  onSave: (body: string) => Promise<string | null>;
  onDone: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  async function save() {
    const body = value.trim();
    if (!body || saving) return;
    if (body === initial) return onDone();
    setSaving(true);
    const failure = await onSave(body);
    setSaving(false);
    if (failure) setError(failure);
    else onDone();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onDone();
    } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void save();
    }
  }

  return (
    <div className="flex flex-col gap-100">
      <textarea
        ref={field}
        aria-label="Edit message"
        aria-invalid={error ? true : undefined}
        aria-describedby="edit-hint"
        value={value}
        rows={2}
        disabled={saving}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        className="body min-h-input w-full resize-none rounded-md border border-ink-muted bg-surface p-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      {error ? (
        <p id="edit-hint" role="alert" className="small text-danger">
          {error}
        </p>
      ) : (
        <p id="edit-hint" className="small text-ink-muted">
          Enter to save · Esc to cancel
        </p>
      )}
    </div>
  );
}

/** SCR-04 "Delete confirm": a modal dialog; focus stays inside and Esc cancels (AC-18). */
export function DeleteDialog({
  row,
  onClose,
  onConfirm,
}: {
  row: Row | null;
  onClose: () => void;
  onConfirm: (row: Row) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (row && !el.open) el.showModal();
    if (!row && el.open) el.close();
  }, [row]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-title"
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <h2 id="delete-title" className="title">
        Delete message?
      </h2>
      <p className="body mt-200 text-ink-muted">This can&apos;t be undone.</p>
      <div className="mt-400 flex justify-end gap-200">
        <button
          type="button"
          onClick={onClose}
          className="h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => row && void onConfirm(row)}
          className="h-control rounded-md bg-danger px-300 body-strong text-on-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          Delete
        </button>
      </div>
    </dialog>
  );
}
