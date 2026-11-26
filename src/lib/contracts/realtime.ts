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

/** An edit (AC-18) on channel:{id}; replies change it too from Slice 5 (data-model §7.2). */
export const MessageUpdated = z.object({
  type: z.literal("message.updated"),
  messageId: z.uuid(),
  parentId: z.uuid().nullable(),
  changeSeq: z.number().int(),
  v: z.literal(1),
});
export type MessageUpdated = z.infer<typeof MessageUpdated>;

/** A delete (AC-18) on channel:{id}. */
export const MessageDeleted = z.object({
  type: z.literal("message.deleted"),
  messageId: z.uuid(),
  parentId: z.uuid().nullable(),
  changeSeq: z.number().int(),
  v: z.literal(1),
});
export type MessageDeleted = z.infer<typeof MessageDeleted>;

export const userTopic = (userId: string) => `user:${userId}`;

/** Sent to user:{id} when that user is added to or removed from a channel (AC-14 (5), AC-12). */
export const MembershipChanged = z.object({
  type: z.literal("membership.changed"),
  channelId: z.uuid(),
  change: z.enum(["added", "removed"]),
  v: z.literal(1),
});
export type MembershipChanged = z.infer<typeof MembershipChanged>;

/** Sent to user:{id} when a message mentions that user (AC-23, data-model §7.2). Ids only. */
export const MentionCreated = z.strictObject({
  type: z.literal("mention.created"),
  messageId: z.uuid(),
  channelId: z.uuid(),
  v: z.literal(1),
});
export type MentionCreated = z.infer<typeof MentionCreated>;
