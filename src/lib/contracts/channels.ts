import { z } from "zod";

// Channel contracts (docs/api.md §3.3). ChannelView is what GET /api/channels/:id returns:
// a member sees the channel; a non-member of a private channel sees its name and lock only
// (AC-07, ADR-0004 A12); guests and outsiders get channel_not_found instead (AC-37).

export const ChannelVisibility = z.enum(["public", "private"]);
export type ChannelVisibility = z.infer<typeof ChannelVisibility>;

/** ADR-0017: a direct message is a channel with a kind; `dm` is one to one, `group_dm` 3 to 8. */
export const ChannelKind = z.enum(["channel", "dm", "group_dm"]);
export type ChannelKind = z.infer<typeof ChannelKind>;

export const WorkspaceRole = z.enum(["member", "admin", "guest"]);

/** A person in a direct message (ChannelView.participants, dm_state.participants). */
export const DmParticipant = z.object({
  id: z.uuid(),
  displayName: z.string(),
  avatarColor: z.number().int(),
  role: WorkspaceRole,
});
export type DmParticipant = z.infer<typeof DmParticipant>;

export const ChannelView = z.object({
  id: z.uuid(),
  // For a direct message: the other participants' names (docs/api.md §3.3).
  name: z.string(),
  visibility: ChannelVisibility,
  // A view from before Slice 9 has no kind: it is a channel.
  kind: ChannelKind.default("channel"),
  // Direct messages only: everyone in the conversation, the caller included (AC-45).
  participants: z.array(DmParticipant).optional(),
  membership: z.enum(["member", "none"]),
  // Only when membership = "member", or public and the caller isn't a guest:
  topic: z.string().nullable().optional(),
  memberCount: z.number().int().optional(),
  lastSeq: z.number().int().optional(),
  lastReadSeq: z.number().int().optional(),
  // Only when membership = "none":
  canJoin: z.boolean().optional(),
  joinRequest: z
    .object({
      status: z.enum(["pending", "declined"]),
      retryAfter: z.number().int().optional(),
    })
    .nullable()
    .optional(),
  // Only for a member (not a guest) of a private channel: join requests pending and not past
  // expires_at (AC-33, AC-34; docs/plans/slice-7.md Q-S7-4).
  pendingRequests: z.number().int().min(0).optional(),
});
export type ChannelView = z.infer<typeof ChannelView>;

/** docs/api.md §3.4 (Q-S7-3): a pending request past expiresAt reads as expired (AC-34). */
export const JoinRequestStatus = z.enum([
  "pending",
  "approved",
  "declined",
  "expired",
  "cancelled",
]);
export type JoinRequestStatus = z.infer<typeof JoinRequestStatus>;

export const JoinRequest = z.object({
  id: z.uuid(),
  channelId: z.uuid(),
  requesterId: z.uuid(),
  status: JoinRequestStatus,
  createdAt: z.string(),
  expiresAt: z.string(),
  decidedAt: z.string().nullable(),
  decidedBy: z.uuid().nullable(),
});
export type JoinRequest = z.infer<typeof JoinRequest>;

/** POST /api/channels/:id/members (AC-08, AC-14 (5)). */
export const AddMemberBody = z.strictObject({ userId: z.uuid() });
export type AddMemberBody = z.infer<typeof AddMemberBody>;

/**
 * AC-35: 1–80 lowercase letters, numbers, hyphens and underscores. The name is trimmed and
 * lowercased first, because names are unique regardless of case (data-model §4.4, Q-S3-1).
 */
export const CHANNEL_NAME_RULE =
  "Use lowercase letters, numbers, hyphens and underscores (up to 80)";
export const ChannelName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_-]{1,80}$/, CHANNEL_NAME_RULE);

/** AC-11: a topic is at most 250 characters; empty clears it. */
export const ChannelTopic = z.string().max(250);

/** POST /api/workspaces/:wsId/channels (AC-05, AC-35). */
export const CreateChannelBody = z.strictObject({
  name: ChannelName,
  visibility: ChannelVisibility,
  topic: ChannelTopic.optional(),
});
export type CreateChannelBody = z.infer<typeof CreateChannelBody>;

/** PATCH /api/channels/:id (AC-11). */
export const UpdateChannelBody = z.strictObject({ topic: ChannelTopic });
export type UpdateChannelBody = z.infer<typeof UpdateChannelBody>;

/** `POST /api/channels/:id/read` (AC-27): the newest seq the caller has seen. */
export const MarkReadBody = z.strictObject({ seq: z.number().int().min(0) });
export type MarkReadBody = z.infer<typeof MarkReadBody>;
