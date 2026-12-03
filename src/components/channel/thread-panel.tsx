"use client";

import { ArrowLeft, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { conversationLabel } from "@/lib/channels/label";
import type { ChannelKind } from "@/lib/contracts/channels";
import type { Attachment } from "@/lib/contracts/files";
import { ERRORS, type ErrorBody } from "@/lib/contracts/errors";
import { draftKey, EMPTY_DRAFT } from "@/lib/drafts/store";
import { exitDuration } from "@/lib/motion";
import { useDraft } from "@/lib/drafts/use-draft";
import type { Message } from "@/lib/contracts/messages";
import { applyChange, type Row } from "@/lib/messages/apply";
import { messageById, PAGE_SIZE, threadReplies } from "@/lib/messages/read";
import { useSupabase } from "@/lib/realtime/provider";
import { Composer } from "./composer";
import { DateDivider, DeleteDialog, MessageRow, useMessageLayout } from "./message-list";
import { ThreadPanelFollow } from "./thread-follow-action";

interface ThreadPanelProps {
  workspaceId: string;
  channelId: string;
  channelName: string;
  kind?: ChannelKind;
  parentId: string;
  /** A search result for a reply (AC-49): this reply is loaded, brought into view and marked. */
  highlightReplyId?: string | null;
  viewer: Message["author"];
  /** The SCR-04 disabled-with-reason composer when the viewer can't post (AC-14 (1), AC-21). */
  disabledComposer: ReactNode | null;
  /** Bumped by the channel screen on every event touching this thread, and on a rejoin. */
  version: number;
  /** While the connection is down, sends wait and are posted after the catch-up (hld §4.5). */
  reconnecting: boolean;
  onClose: () => void;
  /** AC-25: the composer's text on each change, for the channel's throttled `typing` event. */
  onTyping?: (text: string) => void;
}

type Load = "loading" | "error" | "ready";

/**
 * SCR-05 · Thread panel (handoff §2 ThreadPanel): the parent, then its replies oldest first, and a
 * compact composer that posts with `parentId` (AC-20). Everything is read under RLS, so it only
 * shows what the viewer may read (AC-21). Docked 380 px from `desktop`, an overlay on tablet, full
 * screen below.
 */
export function ThreadPanel(props: ThreadPanelProps) {
  const { workspaceId, channelId, channelName, parentId, viewer, version, reconnecting } = props;
  const { kind = "channel", highlightReplyId = null } = props;
  const supabase = useSupabase();
  const [load, setLoad] = useState<Load>("loading");
  const [parent, setParent] = useState<Message | null>(null);
  const [replies, setReplies] = useState<Row[]>([]);
  const replyItems = useMessageLayout(replies);
  // AC-62: the thread's own draft, kept in the browser per user, workspace, channel and thread.
  const [draft, setDraft] = useDraft(draftKey(viewer.id, workspaceId, channelId, parentId));
  const draftNow = useRef(draft);
  useEffect(() => {
    draftNow.current = draft;
  });
  const [composerError, setComposerError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Row | null>(null);
  const queued = useRef<Row[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  // AC-101: the panel slides out (duration-base) before it goes; at once with reduced motion.
  const [closing, setClosing] = useState(false);
  function close() {
    if (closing) return;
    const ms = exitDuration();
    if (ms === 0) return props.onClose();
    setClosing(true);
    setTimeout(props.onClose, ms);
  }

  /** Reads the parent and its replies; keeps optimistic rows that haven't been stored yet. */
  const read = useCallback(
    async (showLoading: boolean) => {
      if (showLoading) setLoad("loading");
      try {
        const [message, firstPage] = await Promise.all([
          messageById(supabase, workspaceId, parentId, viewer.id),
          threadReplies(supabase, workspaceId, parentId, viewer.id),
        ]);
        // AC-49: a reply beyond the first page is found by reading on, a page at a time (bounded).
        const list = [...firstPage];
        let page = firstPage;
        for (
          let pages = 0;
          highlightReplyId &&
          pages < 20 &&
          page.length >= PAGE_SIZE &&
          !list.some((reply) => reply.id === highlightReplyId);
          pages++
        ) {
          page = await threadReplies(supabase, workspaceId, parentId, viewer.id, page.at(-1)!.seq);
          list.push(...page);
        }
        // Only a top-level message of this channel has a thread here.
        if (!message || message.channelId !== channelId || message.parentId !== null) {
          setLoad("error");
          return;
        }
        setParent(message);
        setReplies((current) => {
          let next: Row[] = list;
          for (const row of current)
            if (row.status !== undefined && !list.some((m) => m.clientMsgId === row.clientMsgId))
              next = [...next, row];
          return next;
        });
        setLoad("ready");
      } catch {
        if (showLoading) setLoad("error");
      }
    },
    [supabase, workspaceId, channelId, parentId, viewer.id, highlightReplyId],
  );

  // The panel is keyed by the thread id, so each thread starts in "loading". Live: the channel
  // screen bumps `version` for this thread's events (AC-20) and the replies are read again.
  useEffect(() => {
    // The state updates happen once the request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read(false);
  }, [version, read]);

  useEffect(() => heading.current?.focus(), []);

  // E-06: opened at a mention in this thread, the mentioned reply is brought into view.
  const panel = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (load !== "ready" || scrolled.current) return;
    scrolled.current = true;
    // AC-49 first (a search result), then E-06 (a mention).
    (
      panel.current?.querySelector("[data-search-target]") ??
      panel.current?.querySelector('[data-mentions-you="true"]')
    )?.scrollIntoView({ block: "center" });
  }, [load]);

  function send(body: string, attachments: Attachment[]) {
    const clientMsgId = crypto.randomUUID();
    const optimistic: Row = {
      id: `pending:${clientMsgId}`,
      channelId,
      parentId,
      author: viewer,
      body,
      seq: Number.MAX_SAFE_INTEGER,
      changeSeq: 0,
      createdAt: new Date().toISOString(),
      editedAt: null,
      deleted: false,
      replyCount: 0,
      lastReplyAt: null,
      mentions: [],
      attachments,
      clientMsgId,
      kind: "user",
      system: null,
      status: "sending",
    };
    setDraft(EMPTY_DRAFT);
    setComposerError(null);
    setReplies((current) => [...current, optimistic]);
    if (reconnecting) queued.current.push(optimistic);
    else void deliver(optimistic);
  }

  /** AC-63: ↑ in an empty thread composer edits the viewer's newest reply, if there is one. */
  function editLast() {
    const mine = replies.findLast(
      (row) => row.author.id === viewer.id && row.status === undefined && !row.deleted,
    );
    if (mine) setEditing(mine.id);
  }

  /** AC-31: Retry resends the same body and clientMsgId. */
  function retry(row: Row) {
    setReplies((current) =>
      current.map((r) => (r.id === row.id ? { ...r, status: "sending" as const } : r)),
    );
    void deliver(row);
  }

  /** POSTs a reply; on failure it stays as "Not sent" with Retry (AC-31, hld §4.1). */
  async function deliver(row: Row) {
    const { body, clientMsgId, attachments } = row;
    try {
      const response = await fetch(`/api/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body,
          clientMsgId,
          parentId,
          attachmentIds: attachments.map((file) => file.id),
        }),
      });
      if (response.ok) {
        const message = (await response.json()) as Message;
        setReplies((current) => applyChange(current, message));
        return;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      const code = error?.error.code;
      if (
        code === "not_a_member" ||
        code === "channel_not_found" ||
        code === "message_too_long" ||
        code === "attachment_not_found" ||
        code === "attachment_not_ready" ||
        code === "too_many_files" ||
        code === "invalid_parent"
      ) {
        // Keep the unsent text (ADR-0004; AC-41), with the reason under the composer.
        setReplies((current) => current.filter((r) => r.id !== row.id));
        if (body && draftNow.current.text === "") setDraft({ text: body, picks: [] });
        setComposerError(ERRORS[code].message);
        if (code === "invalid_parent") void read(false);
        return;
      }
    } catch {
      // Network failure or a lost response: "Not sent" with Retry.
    }
    setReplies((current) =>
      current.map((r) => (r.id === row.id ? { ...r, status: "failed" as const } : r)),
    );
  }

  /** Sends queued while offline are posted once the connection is back (hld §4.5). */
  const latestDeliver = useRef(deliver);
  useEffect(() => {
    latestDeliver.current = deliver;
  });
  useEffect(() => {
    if (reconnecting) return;
    for (const row of queued.current.splice(0)) void latestDeliver.current(row);
  }, [reconnecting]);

  /** AC-18 on a reply: PATCH /api/messages/:id. */
  async function edit(id: string, body: string): Promise<string | null> {
    try {
      const response = await fetch(`/api/messages/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (response.ok) {
        const message = (await response.json()) as Message;
        setReplies((current) => applyChange(current, message));
        return null;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      if (error?.error.code === "message_too_long")
        return "Messages can be up to 4,000 characters.";
      if (error?.error.code === "message_not_found") return "This message was deleted.";
    } catch {
      // Reported below; the editor keeps the text.
    }
    return "Couldn't save your edit. Try again.";
  }

  /** AC-18 on a reply: DELETE /api/messages/:id; the parent's count drops (AC-36). */
  async function remove(id: string) {
    try {
      const response = await fetch(`/api/messages/${id}`, { method: "DELETE" });
      if (response.ok || response.status === 404)
        setReplies((current) => current.filter((row) => row.id !== id));
    } catch {
      // The reply stays; the user can try again.
    }
  }

  return (
    <aside
      ref={panel}
      aria-label="Thread"
      data-thread-panel
      data-closing={closing || undefined}
      className="fixed inset-0 z-20 flex flex-col bg-surface max-tablet:pt-safe max-tablet:pr-safe max-tablet:pl-safe tablet:absolute tablet:inset-y-0 tablet:right-0 tablet:left-auto tablet:w-thread tablet:border-l tablet:border-ink-muted tablet:shadow-modal desktop:static desktop:shrink-0 desktop:shadow-none"
    >
      <header className="flex h-header items-center gap-200 border-b border-ink-muted px-400">
        <button
          type="button"
          aria-label="Close thread"
          onClick={close}
          className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus tablet:order-last tablet:ml-auto"
        >
          <ArrowLeft aria-hidden size={16} className="tablet:hidden" />
          <X aria-hidden size={16} className="max-tablet:hidden" />
        </button>
        <h2 ref={heading} tabIndex={-1} className="title truncate focus:outline-none">
          Thread · {conversationLabel(kind, channelName)}
        </h2>
        {/* Slice 18 (AC-90, AC-87): follow or unfollow; opening marks the thread read. */}
        <ThreadPanelFollow threadId={parentId} version={version} />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-400">
        {load === "loading" && (
          <div role="status" aria-busy data-skeleton="thread" className="flex flex-col gap-300">
            <span className="sr-only">Loading replies</span>
            {[0, 1, 2].map((n) => (
              <div key={n} aria-hidden className="flex gap-200">
                <span className="size-avatar shrink-0 rounded-md bg-ink-muted/20 motion-safe:animate-pulse" />
                <span className="h-input flex-1 rounded-md bg-ink-muted/20 motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        )}
        {load === "error" && (
          <div role="alert" className="flex flex-col items-start gap-200">
            <p className="body">Couldn&apos;t load replies</p>
            <button
              type="button"
              onClick={() => void read(true)}
              className="h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              Retry
            </button>
          </div>
        )}
        {load === "ready" && parent && (
          <>
            {parent.deleted ? (
              // AC-36: the replies stay; the parent's text is gone.
              <p className="body italic text-ink-muted">The original message was deleted</p>
            ) : (
              <ol>
                <MessageRow
                  row={parent}
                  own={false}
                  editing={false}
                  onStartEdit={() => {}}
                  onEndEdit={() => {}}
                  onSave={async () => null}
                  onAskDelete={() => {}}
                  onRetry={() => {}}
                />
              </ol>
            )}
            <p className="small my-300 border-b border-ink-muted pb-100 text-ink-muted">
              {replies.length === 0
                ? "No replies yet"
                : `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
            </p>
            {replies.length > 0 && (
              // AC-78, AC-79: replies group and get day dividers as in the channel.
              <ol aria-label="Replies" data-message-list className="flex flex-col">
                {replyItems.map((item) =>
                  item.type === "day" ? (
                    <DateDivider key={`day:${item.key}`} item={item} />
                  ) : item.type === "message" ? (
                    <MessageRow
                      key={item.row.clientMsgId ?? item.row.id}
                      row={item.row}
                      grouped={item.grouped}
                      searchTarget={item.row.id === highlightReplyId}
                      own={item.row.author.id === viewer.id && item.row.status === undefined}
                      editing={editing === item.row.id}
                      onStartEdit={() => setEditing(item.row.id)}
                      onEndEdit={() => setEditing(null)}
                      onSave={(body) => edit(item.row.id, body)}
                      onAskDelete={() => setConfirming(item.row)}
                      onRetry={() => retry(item.row)}
                    />
                  ) : null,
                )}
              </ol>
            )}
          </>
        )}
      </div>

      <div className="border-t border-ink-muted p-300">
        {props.disabledComposer ?? (
          <Composer
            channelId={channelId}
            parentId={parentId}
            id="thread-composer"
            label="Reply"
            placeholder="Reply…"
            channelName={channelName}
            kind={kind}
            draft={draft}
            onDraftChange={(next) => {
              setDraft(next);
              setComposerError(null);
              props.onTyping?.(next.text);
            }}
            onEditLast={editLast}
            onSend={send}
            error={composerError}
          />
        )}
      </div>
      <DeleteDialog
        row={confirming}
        onClose={() => setConfirming(null)}
        onConfirm={async (row) => {
          setConfirming(null);
          await remove(row.id);
        }}
      />
    </aside>
  );
}
