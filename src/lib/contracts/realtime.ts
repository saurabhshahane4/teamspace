import { z } from "zod";

// Realtime events (docs/api.md §6). Payloads carry ids only (security rule 3): clients refetch
// the message under RLS. Every server event has `v: 1`.

export const channelTopic = (channelId: string) => `channel:${channelId}`;

export const MessageCreated = z.object({
  type: z.literal("message.created"),
  messageId: z.uuid(),
  parentId: z.uuid().nullable(),
  authorId: z.uuid(),
  seq: z.number().int(),
  changeSeq: z.number().int(),
  v: z.literal(1),
});
export type MessageCreated = z.infer<typeof MessageCreated>;

export const userTopic = (userId: string) => `user:${userId}`;

/** Sent to user:{id} when that user is added to or removed from a channel (AC-14 (5), AC-12). */
export const MembershipChanged = z.object({
  type: z.literal("membership.changed"),
  channelId: z.uuid(),
  change: z.enum(["added", "removed"]),
  v: z.literal(1),
});
export type MembershipChanged = z.infer<typeof MembershipChanged>;
