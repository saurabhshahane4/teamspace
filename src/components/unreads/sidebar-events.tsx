"use client";

import { parseDmMessageCreated } from "@/lib/contracts/direct-messages";
import { parseReadStateUpdated } from "@/lib/contracts/realtime";
import { useMentionCounts } from "@/lib/mentions/counts";
import { useUserEvents } from "@/lib/realtime/provider";
import { useUnreadCounts } from "@/lib/unreads/counts";

/**
 * On a page that isn't a conversation (Unreads, Threads), passes the person's own events to the
 * sidebar's live counts, as the channel screen does on its page: `read_state.updated` (read, or
 * marked unread, in any tab: AC-26, AC-86, AC-88), `dm.message.created` (Q-S9-20) and
 * `mention.created` (AC-23). Counts are re-read under RLS; events carry ids only.
 */
export function SidebarEvents() {
  const unreads = useUnreadCounts();
  const mentions = useMentionCounts();
  useUserEvents((event, payload) => {
    if (event === "read_state.updated") {
      const parsed = parseReadStateUpdated(payload);
      if (parsed) unreads?.onEvent(parsed);
      void mentions?.refresh(); // Mark as read also marks the conversation's mentions seen
    } else if (event === "dm.message.created") {
      const parsed = parseDmMessageCreated(payload);
      if (parsed) unreads?.onEvent({ ...parsed, type: "message.created", kind: "user" });
    } else if (event === "mention.created") {
      void mentions?.refresh();
    }
  });
  return null;
}
