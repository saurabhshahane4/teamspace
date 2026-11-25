"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { Message } from "@/lib/contracts/messages";
import type { MessageCreated } from "@/lib/contracts/realtime";
import { messageById } from "@/lib/messages/read";
import { useChannelTopic, useSupabase } from "@/lib/realtime/provider";
import { Composer } from "./composer";

type Row = Message & { status?: "sending" | "failed" };

interface MessageListProps {
  workspaceId: string;
  channelId: string;
  channelName: string;
  viewer: Message["author"];
  initialMessages: Message[];
  /** Only channel members get a composer (AC-14 (1) states arrive in Slice 1). */
  canPost: boolean;
}

/**
 * The channel's messages, oldest first, with live delivery (basic AC-16) and optimistic posting
 * (AC-13). Rows are keyed by id; an optimistic row is matched to its message by clientMsgId.
 */
export function MessageList(props: MessageListProps) {
  const { workspaceId, channelId, channelName, viewer, initialMessages, canPost } = props;
  const supabase = useSupabase();
  const [rows, setRows] = useState<Row[]>(initialMessages);
  const bottom = useRef<HTMLLIElement>(null);

  const upsert = useCallback((message: Message) => {
    setRows((current) => merge(current, message));
  }, []);

  const live = useChannelTopic(channelId, async (event: MessageCreated) => {
    if (event.parentId !== null) return; // replies belong to threads (Slice 5)
    const message = await messageById(supabase, workspaceId, event.messageId, viewer.id);
    if (message) upsert(message);
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [rows.length]);

  async function send(body: string) {
    const clientMsgId = crypto.randomUUID();
    const optimistic: Row = {
      id: `pending:${clientMsgId}`,
      channelId,
      parentId: null,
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
      clientMsgId,
      status: "sending",
    };
    setRows((current) => [...current, optimistic]);

    let failed = true;
    try {
      const response = await fetch(`/api/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body, clientMsgId }),
      });
      if (response.ok) {
        upsert((await response.json()) as Message);
        failed = false;
      } else {
        await (response.json() as Promise<ErrorBody>).catch(() => null);
      }
    } catch {
      // Network failure: shown as "Not sent" below. Retry arrives in Slice 2.
    }
    if (failed)
      setRows((current) =>
        current.map((row) => (row.id === optimistic.id ? { ...row, status: "failed" } : row)),
      );
  }

  return (
    <>
      <section
        aria-label={`Messages in #${channelName}`}
        data-realtime={live}
        className="flex-1 overflow-y-auto"
      >
        {rows.length === 0 ? (
          <p className="p-400 text-ink-muted">No messages yet.</p>
        ) : (
          <ol className="flex flex-col gap-300 p-400">
            {rows.map((row) => (
              <MessageRow key={row.clientMsgId ?? row.id} row={row} />
            ))}
            <li ref={bottom} aria-hidden className="h-0" />
          </ol>
        )}
      </section>
      <div className="border-t border-ink-muted p-400">
        {canPost ? (
          <Composer channelName={channelName} onSend={send} />
        ) : (
          <p className="text-ink-muted">You&apos;re not a member of #{channelName}.</p>
        )}
      </div>
    </>
  );
}

function MessageRow({ row }: { row: Row }) {
  return (
    <li className={row.status === "sending" ? "opacity-70" : undefined}>
      <div className="flex items-baseline gap-200">
        <span className="body-strong">{row.author.displayName}</span>
        <time dateTime={row.createdAt} className="small text-ink-muted" suppressHydrationWarning>
          {new Date(row.createdAt).toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
        {row.status === "failed" && <span className="small text-danger">Not sent</span>}
      </div>
      {/* Plain text only: message bodies are never rendered as HTML (security rule 7). */}
      <p className="body whitespace-pre-wrap break-words">{row.body}</p>
    </li>
  );
}

/** Adds or replaces a message: same id, or the optimistic row with its clientMsgId. */
export function merge(rows: Row[], message: Message): Row[] {
  const at = rows.findIndex(
    (row) =>
      row.id === message.id || (!!message.clientMsgId && row.clientMsgId === message.clientMsgId),
  );
  const next = at === -1 ? [...rows, message] : rows.with(at, message);
  // A row can match twice (realtime and the 201 both arrive): keep one per id.
  const seen = new Set<string>();
  return next
    .filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
    .sort((a, b) => a.seq - b.seq);
}
