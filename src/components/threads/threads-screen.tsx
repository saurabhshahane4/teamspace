"use client";

import { BellOff, Hash, Loader2, Lock, MessagesSquare, User, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "@/components/channel/composer";
import { CatchUpMessage } from "@/components/unreads/unreads-screen";
import { useCatchUpCounts } from "@/lib/catch-up/provider";
import {
  readThreads,
  type FollowedThread,
  type ThreadsCursor,
  type ThreadsPage,
} from "@/lib/catch-up/read";
import { markThreadRead, setThreadFollow } from "@/lib/catch-up/write";
import type { Attachment } from "@/lib/contracts/files";
import { ERRORS, type ErrorBody } from "@/lib/contracts/errors";
import { draftKey, EMPTY_DRAFT } from "@/lib/drafts/store";
import { useDraft } from "@/lib/drafts/use-draft";
import { useSupabase } from "@/lib/realtime/provider";

const SECONDARY =
  "flex h-control shrink-0 items-center justify-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface ThreadsScreenProps {
  workspaceId: string;
  viewerId: string;
  /** The first page, read on the server as the signed-in person; null when it couldn't be read. */
  initial: ThreadsPage | null;
}

/**
 * SCR-20 · Threads (AC-87, AC-90; docs/screens.md SCR-20). The threads the person follows, most
 * recent reply first, each with its parent, its latest 3 replies, an unread mark and a reply box
 * (the existing composer, unchanged). Read under the person's RLS, so a thread they can no longer
 * read is absent (AC-21); it reads again on `thread.changed` and `activity.created` through the
 * layout's counts. Replying marks the thread read (the reply's own trigger), and so does opening it.
 */
export function ThreadsScreen({ workspaceId, viewerId, initial }: ThreadsScreenProps) {
  const supabase = useSupabase();
  const catchUp = useCatchUpCounts();
  const [threads, setThreads] = useState<FollowedThread[]>(initial?.threads ?? []);
  const [next, setNext] = useState<ThreadsCursor | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(initial === null);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const page = await readThreads(supabase, workspaceId, viewerId);
      if (request !== latest.current) return;
      setThreads(page.threads);
      setNext(page.next);
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [supabase, workspaceId, viewerId]);

  const version = catchUp?.version ?? 0;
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
      const page = await readThreads(supabase, workspaceId, viewerId, next);
      setThreads((current) => [...current, ...page.threads]);
      setNext(page.next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  async function unfollow(thread: FollowedThread) {
    setThreads((current) => current.filter((t) => t.id !== thread.id));
    if (!(await setThreadFollow(thread.id, false))) void reload();
    void catchUp?.refresh();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-400 p-400">
        <h1 className="title flex items-center gap-100">
          <MessagesSquare aria-hidden size={16} />
          Threads
        </h1>

        {failed && (
          <div className="flex flex-wrap items-center gap-200">
            <p role="alert" className="body text-danger">
              Couldn&apos;t load threads. Try again.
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

        {threads.length === 0 && !failed && (
          <div className="flex flex-col gap-100 py-600 text-center" data-threads-empty>
            <p className="body-strong">No threads yet.</p>
            <p className="body text-ink-muted">
              Threads you start, reply in or are mentioned in show up here. Follow any thread from
              its message or thread panel.
            </p>
          </div>
        )}

        {threads.length > 0 && (
          <ol aria-label="Followed threads" className="flex flex-col gap-500">
            {threads.map((thread) => (
              <li key={thread.id} data-followed-thread={thread.id}>
                <ThreadCard
                  workspaceId={workspaceId}
                  viewerId={viewerId}
                  thread={thread}
                  onUnfollow={() => void unfollow(thread)}
                  onReplied={() => void reload()}
                />
              </li>
            ))}
          </ol>
        )}

        {next && (
          <button
            type="button"
            className={`${SECONDARY} self-center`}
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

function ThreadCard({
  workspaceId,
  viewerId,
  thread,
  onUnfollow,
  onReplied,
}: {
  workspaceId: string;
  viewerId: string;
  thread: FollowedThread;
  onUnfollow: () => void;
  onReplied: () => void;
}) {
  const { conversation } = thread;
  const [draft, setDraft] = useDraft(draftKey(viewerId, workspaceId, conversation.id, thread.id));
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const unread = thread.unreadCount > 0;
  const open = `/w/${workspaceId}/c/${conversation.id}?thread=${thread.id}`;
  const headingId = `thread-${thread.id}`;
  const earlier = thread.replyCount - thread.replies.length;
  const Icon =
    conversation.kind === "dm"
      ? User
      : conversation.kind === "group_dm"
        ? Users
        : conversation.visibility === "private"
          ? Lock
          : Hash;

  /** AC-87: the reply posts with `parentId`, as the thread panel's does (AC-20, AC-31). */
  async function send(body: string, attachments: Attachment[]) {
    setSending(true);
    setError(null);
    const saved = draft;
    setDraft(EMPTY_DRAFT);
    try {
      const response = await fetch(`/api/channels/${conversation.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body,
          clientMsgId: crypto.randomUUID(),
          parentId: thread.id,
          attachmentIds: attachments.map((file) => file.id),
        }),
      });
      if (response.ok) {
        onReplied();
        return;
      }
      const failure = await (response.json() as Promise<ErrorBody>).catch(() => null);
      const code = failure?.error.code;
      setError(
        code && code in ERRORS
          ? ERRORS[code as keyof typeof ERRORS].message
          : "Couldn't send your reply.",
      );
    } catch {
      setError("Couldn't send your reply. Try again.");
    } finally {
      setSending(false);
    }
    // Keep the unsent text (ADR-0004).
    setDraft(saved);
  }

  return (
    <article
      aria-labelledby={headingId}
      data-unread={unread || undefined}
      className="flex flex-col gap-300 rounded-md border border-ink-muted p-300"
    >
      <div className="flex flex-wrap items-center gap-200">
        {unread && (
          <span
            aria-hidden
            data-thread-unread
            className="block size-200 shrink-0 rounded-pill bg-accent"
          />
        )}
        <Icon aria-hidden size={14} className="shrink-0 text-ink-muted" />
        <h2 id={headingId} className={`min-w-0 truncate ${unread ? "body-strong" : "body"}`}>
          {conversation.label}
          {unread && <span className="sr-only"> · {thread.unreadCount} unread</span>}
        </h2>
        {thread.muted && (
          <span className="flex items-center gap-050 small text-ink-muted">
            <BellOff aria-hidden size={12} />
            Muted
          </span>
        )}
        <div className="ml-auto flex items-center gap-200">
          <Link
            href={open}
            onClick={() => void markThreadRead(thread.id)}
            className="small text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            Open thread
          </Link>
          <button
            type="button"
            onClick={onUnfollow}
            aria-label={`Unfollow thread in ${conversation.label}`}
            data-unfollow-thread
            className="flex items-center gap-050 small text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <BellOff aria-hidden size={14} />
            Unfollow
          </button>
        </div>
      </div>
      <CatchUpMessage message={thread.parent} />
      {earlier > 0 && (
        <Link
          href={open}
          onClick={() => void markThreadRead(thread.id)}
          className="small text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          {earlier} more {earlier === 1 ? "reply" : "replies"}
        </Link>
      )}
      <ol
        aria-label="Latest replies"
        className="flex flex-col gap-300 border-l-2 border-ink-muted/30 pl-300"
      >
        {thread.replies.map((reply) => (
          <li key={reply.id}>
            <CatchUpMessage message={reply} />
          </li>
        ))}
      </ol>
      <div aria-busy={sending || undefined}>
        <Composer
          channelId={conversation.id}
          id={`thread-reply-${thread.id}`}
          label={`Reply in thread in ${conversation.label}`}
          placeholder="Reply…"
          channelName={conversation.label}
          kind={conversation.kind}
          draft={draft}
          onDraftChange={(value) => {
            setDraft(value);
            setError(null);
          }}
          onSend={(body, attachments) => void send(body, attachments)}
          error={error}
        />
      </div>
    </article>
  );
}
