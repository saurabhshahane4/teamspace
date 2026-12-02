import { markUnreadRoute } from "@/lib/catch-up/routes";

// docs/api.md §3.5c · POST /api/messages/:id/unread → 200 { channelId, lastReadSeq } (AC-88). The
// caller's read position moves to just before the message; read_state.updated (with `back`) tells
// every tab.
export const POST = markUnreadRoute();
