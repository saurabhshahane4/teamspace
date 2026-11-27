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

/**
 * A `mention.created` broadcast, or null. Broadcasts sent from the database carry delivery fields
 * of Realtime's own (an `id`) next to ours, so only the contract's keys are checked and passed on;
 * the event still only triggers a refetch under RLS (security rule 3). realtime.test.ts.
 */
export function parseMentionCreated(payload: unknown): MentionCreated | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, messageId, channelId, v } = payload as Record<string, unknown>;
  const parsed = MentionCreated.safeParse({ type, messageId, channelId, v });
  return parsed.success ? parsed.data : null;
}

/**
 * Sent to user:{id} when that user's `last_read_seq` moves (AC-27, data-model §7.2), so every tab
 * and device clears the channel's count. Ids and numbers only.
 */
export const ReadStateUpdated = z.strictObject({
  type: z.literal("read_state.updated"),
  channelId: z.uuid(),
  lastReadSeq: z.number().int().min(0),
  v: z.literal(1),
});
export type ReadStateUpdated = z.infer<typeof ReadStateUpdated>;

/** A `read_state.updated` broadcast, or null. Contract keys only, as `parseMentionCreated`. */
export function parseReadStateUpdated(payload: unknown): ReadStateUpdated | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, channelId, lastReadSeq, v } = payload as Record<string, unknown>;
  const parsed = ReadStateUpdated.safeParse({ type, channelId, lastReadSeq, v });
  return parsed.success ? parsed.data : null;
}

/**
 * Typing has a topic of its own, `typing:{channelId}` (ADR-0015): members send there, anyone who
 * can read the channel listens. `channel:{id}` is listen-only for clients.
 */
export const typingTopic = (channelId: string) => `typing:${channelId}`;

/** The `typing` broadcast event on typing:{channelId}, sent by clients (AC-25, ADR-0015). */
export const TYPING_EVENT = "typing";
export const Typing = z.strictObject({ userId: z.uuid() });
export type Typing = z.infer<typeof Typing>;

/** A `typing` payload, or null. Only the user id is passed on. */
export function parseTyping(payload: unknown): Typing | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { userId } = payload as Record<string, unknown>;
  const parsed = Typing.safeParse({ userId });
  return parsed.success ? parsed.data : null;
}

/** Realtime Presence on workspace:{id} (AC-24, ADR-0008). */
export const workspaceTopic = (workspaceId: string) => `workspace:${workspaceId}`;

export const PresenceStatus = z.enum(["online", "away"]);
export type PresenceStatus = z.infer<typeof PresenceStatus>;

/** What each signed-in client tracks on workspace:{id}. */
export const PresenceState = z.strictObject({ userId: z.uuid(), status: PresenceStatus });
export type PresenceState = z.infer<typeof PresenceState>;

/** A presence entry, or null. Realtime adds `presence_ref`; only the contract's keys are kept. */
export function parsePresenceState(payload: unknown): PresenceState | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { userId, status } = payload as Record<string, unknown>;
  const parsed = PresenceState.safeParse({ userId, status });
  return parsed.success ? parsed.data : null;
}
