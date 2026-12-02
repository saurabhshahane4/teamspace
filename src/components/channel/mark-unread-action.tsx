import type { Row } from "@/lib/messages/apply";

// AC-88 · "Mark unread" on a message: the read position moves to just before it, so the
// conversation is bold with the count from there (AC-26) and the "new messages" line sits above it
// (AC-27), in every tab. It is an item of the message's More menu (`MESSAGE_MENU_ITEMS`, AC-80);
// this is the rule for when it shows. Members only, on settled top-level messages (replies aren't
// counted unread).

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
