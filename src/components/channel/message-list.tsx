"use client";

import { useEffect, useRef } from "react";
import type { Message } from "@/lib/contracts/messages";
import type { TopicStatus } from "@/lib/realtime/provider";

export type Row = Message & { status?: "sending" | "failed" };

interface MessageListProps {
  channelName: string;
  rows: Row[];
  /** The `channel:{id}` subscription status, exposed as `data-realtime` for tests. */
  live: TopicStatus;
}

/** The channel's messages, oldest first (SCR-04). Rows are keyed by clientMsgId or id. */
export function MessageList({ channelName, rows, live }: MessageListProps) {
  const bottom = useRef<HTMLLIElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [rows.length]);

  return (
    <section
      aria-label={`Messages in #${channelName}`}
      data-realtime={live}
      className="flex-1 overflow-y-auto"
    >
      {rows.length === 0 ? (
        <p className="p-400 text-ink-muted">No messages yet. Start the conversation.</p>
      ) : (
        <ol className="flex flex-col gap-300 p-400">
          {rows.map((row) => (
            <MessageRow key={row.clientMsgId ?? row.id} row={row} />
          ))}
          <li ref={bottom} aria-hidden className="h-0" />
        </ol>
      )}
    </section>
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
