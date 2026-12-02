"use client";

import { CircleDot } from "lucide-react";
import { useThreadFollows } from "@/lib/catch-up/follows";
import type { Row } from "@/lib/messages/apply";

// AC-88 · "Mark unread" on a message: the read position moves to just before it, so the
// conversation is bold with the count from there (AC-26) and the "new messages" line sits above it
// (AC-27), in every tab. A hover action until Slice 16's More menu takes it (AC-80). Members only,
// on settled top-level messages (replies aren't counted unread).

/** Whether a row offers the action. */
export function canMarkUnreadRow(row: Row, canMarkUnread: boolean): boolean {
  return (
    canMarkUnread &&
    row.status === undefined &&
    row.parentId === null &&
    !row.deleted &&
    row.kind !== "system"
  );
}

export function MarkUnreadAction({ row }: { row: Row }) {
  const follows = useThreadFollows();
  if (!follows || !canMarkUnreadRow(row, follows.canMarkUnread)) return null;
  return (
    <button
      type="button"
      aria-label="Mark unread"
      data-mark-unread
      onClick={() => void follows.markUnread(row.id)}
      className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
    >
      <CircleDot aria-hidden size={16} />
    </button>
  );
}
