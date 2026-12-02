"use client";

import { AtSign, BellOff, CheckCheck, Hash, Inbox, Lock, User, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/channel/message-list";
import { MessageBody } from "@/components/channel/message-body";
import { markAllItems, moreLine } from "@/lib/catch-up/mark";
import { useCatchUpCounts } from "@/lib/catch-up/provider";
import { readUnreads, type ConversationRef, type UnreadConversation } from "@/lib/catch-up/read";
import { markConversationsRead } from "@/lib/catch-up/write";
import type { Message } from "@/lib/contracts/messages";
import { useMentionCounts } from "@/lib/mentions/counts";
import { useSupabase } from "@/lib/realtime/provider";
import { formatUnread } from "@/lib/unreads";
import { useUnreadCounts } from "@/lib/unreads/counts";

const SECONDARY =
  "flex h-control shrink-0 items-center justify-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface UnreadsScreenProps {
  workspaceId: string;
  viewerId: string;
  /** Read on the server as the signed-in person; null when it couldn't be read. */
  initial: UnreadConversation[] | null;
}

/**
 * SCR-19 · Unreads (AC-86; docs/screens.md SCR-19). Each conversation with unread messages, most
 * recently active first, with its unread messages (the newest 50) and "Mark as read"; "Mark all as
 * read" on top. Read under the person's RLS, so only what they can read now appears; it reads again
 * whenever the layout's counts move (a read, a new message or mention, a mute, in any tab). Message
 * text is React text only (security rule 7).
 */
export function UnreadsScreen({ workspaceId, viewerId, initial }: UnreadsScreenProps) {
  const supabase = useSupabase();
  const catchUp = useCatchUpCounts();
  const sidebar = useUnreadCounts();
  const mentions = useMentionCounts();
  const [items, setItems] = useState<UnreadConversation[]>(initial ?? []);
  const [failed, setFailed] = useState(initial === null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const next = await readUnreads(supabase, workspaceId, viewerId);
      if (request !== latest.current) return;
      setItems(next);
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [supabase, workspaceId, viewerId]);

  // Something may have changed the list (here, in another tab, or a new message): read again.
  const version = catchUp?.version ?? 0;
  const seen = useRef(version);
  useEffect(() => {
    if (version === seen.current) return;
    seen.current = version;
    void reload();
  }, [version, reload]);

  async function markRead(conversations: UnreadConversation[]) {
    setError(null);
    const ids = new Set(conversations.map((c) => c.id));
    const before = items;
    setItems((current) => current.filter((c) => !ids.has(c.id)));
    const ok = await markConversationsRead(workspaceId, markAllItems(conversations));
    if (!ok) {
      setItems(before);
      setError("Couldn't mark as read. Try again.");
      return;
    }
    setStatus(
      conversations.length === 1
        ? `${conversations[0].label} marked as read`
        : "All conversations marked as read",
    );
    // read_state.updated clears every tab; re-read here too in case it was missed.
    await Promise.all([sidebar?.refresh(), mentions?.refresh(), catchUp?.refresh()]);
    mentions?.announce();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-400 p-400">
        <div className="flex flex-wrap items-center justify-between gap-200">
          <h1 className="title flex items-center gap-100">
            <Inbox aria-hidden size={16} />
            Unreads
          </h1>
          {items.length > 0 && (
            <button
              type="button"
              className={SECONDARY}
              data-mark-all-read
              onClick={() => void markRead(items)}
            >
              <CheckCheck aria-hidden size={16} />
              Mark all as read
            </button>
          )}
        </div>
        <p role="status" className="sr-only">
          {status}
        </p>
        {error && (
          <p role="alert" className="body text-danger">
            {error}
          </p>
        )}

        {failed && (
          <div className="flex flex-wrap items-center gap-200">
            <p role="alert" className="body text-danger">
              Couldn&apos;t load unreads. Try again.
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

        {items.length === 0 && !failed && (
          <div className="flex flex-col gap-100 py-600 text-center" data-unreads-empty>
            <p className="body-strong">You&apos;re all caught up.</p>
            <p className="body text-ink-muted">
              New messages in your channels and direct messages show up here until you read them.
            </p>
          </div>
        )}

        {items.length > 0 && (
          <ol aria-label="Unread conversations" className="flex flex-col gap-500">
            {items.map((item) => (
              <li key={item.id} data-unread-conversation={item.id}>
                <ConversationSection
                  workspaceId={workspaceId}
                  item={item}
                  onMarkRead={() => void markRead([item])}
                />
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function ConversationIcon({ conversation }: { conversation: ConversationRef }) {
  const Icon =
    conversation.kind === "dm"
      ? User
      : conversation.kind === "group_dm"
        ? Users
        : conversation.visibility === "private"
          ? Lock
          : Hash;
  return <Icon aria-hidden size={14} className="shrink-0 text-ink-muted" />;
}

function ConversationSection({
  workspaceId,
  item,
  onMarkRead,
}: {
  workspaceId: string;
  item: UnreadConversation;
  onMarkRead: () => void;
}) {
  const href = `/w/${workspaceId}/c/${item.id}`;
  const headingId = `unread-${item.id}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-200">
      <div className="flex flex-wrap items-center gap-200 border-b border-ink-muted pb-100">
        <ConversationIcon conversation={item} />
        <h2 id={headingId} className="body-strong min-w-0 truncate">
          <Link
            href={href}
            className="hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            {item.label}
          </Link>
        </h2>
        <span className="rounded-pill bg-badge-bg px-150 small text-badge-text">
          {formatUnread(item.unreadCount)}
          <span className="sr-only"> unread</span>
        </span>
        {item.mentionCount > 0 && (
          <span className="flex items-center gap-050 small text-ink-muted">
            <AtSign aria-hidden size={12} />
            {item.mentionCount}
            <span className="sr-only"> {item.mentionCount === 1 ? "mention" : "mentions"}</span>
          </span>
        )}
        {item.muted && (
          <span className="flex items-center gap-050 small text-ink-muted">
            <BellOff aria-hidden size={12} />
            Muted
          </span>
        )}
        <button
          type="button"
          onClick={onMarkRead}
          data-mark-read
          aria-label={`Mark ${item.label} as read`}
          className="ml-auto small text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          Mark as read
        </button>
      </div>
      {item.more > 0 && (
        <Link
          href={href}
          className="small text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          {moreLine(item.more, item.label)}
        </Link>
      )}
      <ol aria-label={`Unread in ${item.label}`} className="flex flex-col gap-300">
        {item.messages.map((message) => (
          <li key={message.id}>
            <CatchUpMessage message={message} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One message, read-only (SCR-19, SCR-20): avatar, name, time and the formatted text. */
export function CatchUpMessage({ message }: { message: Message }) {
  return (
    <div className="flex gap-200" data-catch-up-message={message.id}>
      <Avatar
        name={message.author.displayName}
        color={message.author.avatarColor}
        person={message.author.id}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-200">
          <span className="body-strong">{message.author.displayName || "Someone"}</span>
          <time
            dateTime={message.createdAt}
            className="small text-ink-muted"
            suppressHydrationWarning
          >
            {new Date(message.createdAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </div>
        <div className="body flex flex-col gap-100 break-words">
          {message.deleted ? (
            <p className="italic text-ink-muted">This message was deleted.</p>
          ) : message.body !== "" ? (
            <MessageBody body={message.body} />
          ) : (
            <p className="text-ink-muted">
              Sent {message.attachments.length === 1 ? "a file" : "files"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
