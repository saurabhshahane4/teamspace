import { z } from "zod";

// Slice 18 contracts (docs/api.md §3.5d, §4, §6; docs/plans/slice-18.md): Unreads, Threads,
// following and marking unread. Events carry ids only (security rule 3); clients re-read under RLS.

/** The most conversations one "Mark all as read" may name (`mark_conversations_read` checks too). */
export const MAX_MARK_READ = 500;

/**
 * `POST /api/workspaces/:wsId/unreads/read` (AC-86): each conversation and the newest seq the
 * person was shown in it. One item is "Mark as read"; all of them is "Mark all as read".
 */
export const MarkConversationsRead = z.strictObject({
  conversations: z
    .array(
      z.strictObject({
        channelId: z.uuid(),
        seq: z.number().int().min(0),
      }),
    )
    .min(1)
    .max(MAX_MARK_READ),
});
export type MarkConversationsRead = z.infer<typeof MarkConversationsRead>;

/** Sent to user:{id} when one of the person's follows or thread read marks changes (AC-87, AC-90). */
export const ThreadChanged = z.strictObject({
  type: z.literal("thread.changed"),
  threadId: z.uuid(),
  v: z.literal(1),
});
export type ThreadChanged = z.infer<typeof ThreadChanged>;

/** A `thread.changed` broadcast, or null. Contract keys only (Realtime adds an `id` of its own). */
export function parseThreadChanged(payload: unknown): ThreadChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, threadId, v } = payload as Record<string, unknown>;
  const parsed = ThreadChanged.safeParse({ type, threadId, v });
  return parsed.success ? parsed.data : null;
}
