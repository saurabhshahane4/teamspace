import { z } from "zod";
import type { SystemInfo } from "@/lib/messages/system";
import type { Attachment } from "./files";

/**
 * `POST /api/channels/:id/messages` body (docs/api.md §3.5). The 4,000-character limit is
 * checked by `post_message` so an over-long body answers 413 message_too_long (AC-41), not 400.
 */
export const PostMessageBody = z
  .strictObject({
    body: z.string().trim(),
    clientMsgId: z.uuid(),
    parentId: z.uuid().nullable().default(null),
    /** Uploads made for this channel (docs/api.md §3.5b); post_message answers 422 too_many_files over 10. */
    attachmentIds: z.array(z.uuid()).max(100).default([]),
  })
  // A message may be files only (Q-S12-5), but never empty.
  .refine((value) => value.body.length > 0 || value.attachmentIds.length > 0, {
    message: "Write a message first.",
    path: ["body"],
  });
export type PostMessageBody = z.infer<typeof PostMessageBody>;

/**
 * `PATCH /api/messages/:id` body (docs/api.md §3.5, AC-18). As for posting, the 4,000-character
 * limit is `edit_message`'s, so an over-long body answers 413 message_too_long (AC-41).
 */
export const EditMessageBody = z.strictObject({
  // Clearing the text passes the contract; edit_message refuses it unless the message still has
  // files (AC-55, Q-S12-5).
  body: z.string().trim(),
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
  /**
   * AC-95: up to 3 different people who replied most recently, newest first (top-level messages
   * read in the browser; [] or absent otherwise). Read under RLS, never a body.
   */
  repliers?: { id: string; displayName: string; avatarColor: number }[];
  mentions: string[];
  /** In upload order; [] when the message has no files (AC-55). */
  attachments: Attachment[];
  /** Only on the caller's own messages. */
  clientMsgId?: string;
  /**
   * `system` for a line the server posted (Slice 13, AC-64: the topic changed), `user` for anything
   * a person wrote. A system line has an empty body; its words are in `system`.
   */
  kind: "user" | "system";
  system: SystemInfo | null;
}
