import { z } from "zod";

/**
 * `POST /api/channels/:id/messages` body (docs/api.md §3.5). The 4,000-character limit is
 * checked by `post_message` so an over-long body answers 413 message_too_long (AC-41), not 400.
 */
export const PostMessageBody = z.strictObject({
  body: z.string().trim().min(1, "Write a message first."),
  clientMsgId: z.uuid(),
  parentId: z.uuid().nullable().default(null),
});
export type PostMessageBody = z.infer<typeof PostMessageBody>;

/**
 * `PATCH /api/messages/:id` body (docs/api.md §3.5, AC-18). As for posting, the 4,000-character
 * limit is `edit_message`'s, so an over-long body answers 413 message_too_long (AC-41).
 */
export const EditMessageBody = z.strictObject({
  body: z.string().trim().min(1, "Write a message first."),
});
export type EditMessageBody = z.infer<typeof EditMessageBody>;

/** `POST /api/mentions/seen` body (docs/api.md §3.5, AC-23): 1 to 100 message ids. */
export const MarkMentionsSeenBody = z.strictObject({
  messageIds: z.array(z.uuid()).min(1).max(100),
});
export type MarkMentionsSeenBody = z.infer<typeof MarkMentionsSeenBody>;

export type WorkspaceRole = "member" | "admin" | "guest";

/** A message as the API and the UI see it (docs/api.md §3.5). */
export interface Message {
  id: string;
  channelId: string;
  parentId: string | null;
  author: { id: string; displayName: string; avatarColor: number; role: WorkspaceRole };
  body: string;
  seq: number;
  changeSeq: number;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  replyCount: number;
  lastReplyAt: string | null;
  mentions: string[];
  /** Only on the caller's own messages. */
  clientMsgId?: string;
}
