import { z } from "zod";

// Channel contracts (docs/api.md §3.3). ChannelView is what GET /api/channels/:id returns:
// a member sees the channel; a non-member of a private channel sees its name and lock only
// (AC-07, ADR-0004 A12); guests and outsiders get channel_not_found instead (AC-37).

export const ChannelVisibility = z.enum(["public", "private"]);
export type ChannelVisibility = z.infer<typeof ChannelVisibility>;

export const ChannelView = z.object({
  id: z.uuid(),
  name: z.string(),
  visibility: ChannelVisibility,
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
});
export type ChannelView = z.infer<typeof ChannelView>;

/** POST /api/channels/:id/members (AC-08, AC-14 (5)). */
export const AddMemberBody = z.strictObject({ userId: z.uuid() });
export type AddMemberBody = z.infer<typeof AddMemberBody>;
