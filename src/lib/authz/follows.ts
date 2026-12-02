import type { SupabaseClient } from "@supabase/supabase-js";
import { canReadChannel, type Decision } from "@/lib/authz/authorize";
import type { ChannelKind } from "@/lib/contracts/channels";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import type { Database } from "@/lib/supabase/database.types";

// Slice 18 · authorize() for following a thread (AC-90) and marking a message unread (AC-88).
// set_thread_follow and mark_unread check the same rules again inside their transaction
// (ADR-0004). Kept apart from authorize.ts so parallel slices don't collide there (FF-4).

type Db = SupabaseClient<Database>;

export type ThreadAction = "thread.follow" | "thread.unfollow" | "message.mark_unread";

export interface ThreadFacts {
  /** null when the message doesn't exist. */
  message: { deleted: boolean; topLevel: boolean; system: boolean; replyCount: number } | null;
  /** The message's channel's workspace; null when there's no message or channel. */
  workspaceId: string | null;
  /** The actor's role in that workspace; null when not a member of it. */
  role: WorkspaceRole | null;
  canReadChannel: boolean;
  isChannelMember: boolean;
}

/**
 * In `set_thread_follow` / `mark_unread`'s order: a caller who can't read the conversation may not
 * learn the message exists (AC-37, AC-45); a system line is no target; a deleted parent keeps its
 * thread only while it has replies; replies are no thread of their own and aren't counted unread
 * (validation_failed); marking unread needs a read position, so a channel member (not_a_member for
 * someone reading a public channel without joining it). Following needs only that the person can
 * read the thread (AC-90). A denial names the workspace only for its members, so the audit row has
 * somewhere to go.
 */
export function decideThread(action: ThreadAction, facts: ThreadFacts): Decision {
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId: facts.role ? facts.workspaceId : null,
  });
  const { message } = facts;
  if (!message || !facts.canReadChannel || !facts.workspaceId) return deny("message_not_found");
  if (message.system) return deny("message_not_found");
  if (action === "message.mark_unread") {
    if (message.deleted) return deny("message_not_found");
    if (!message.topLevel) return deny("validation_failed");
    if (!facts.isChannelMember) return deny("not_a_member");
  } else {
    if (message.deleted && message.replyCount === 0) return deny("message_not_found");
    if (!message.topLevel) return deny("validation_failed");
  }
  return { allowed: true, workspaceId: facts.workspaceId };
}

/** `authorize()` for a thread action: loads the message and its channel's facts, then decides. */
export async function authorizeThread(
  db: Db,
  actorId: string,
  action: ThreadAction,
  resource: { messageId: string },
): Promise<Decision & { channelId: string | null }> {
  const none: ThreadFacts = {
    message: null,
    workspaceId: null,
    role: null,
    canReadChannel: false,
    isChannelMember: false,
  };
  const { data: message, error } = await db
    .from("message")
    .select("channel_id, parent_id, deleted_at, kind, reply_count")
    .eq("id", resource.messageId)
    .maybeSingle();
  if (error) throw error;
  if (!message) return { ...decideThread(action, none), channelId: null };

  const [channel, member] = await Promise.all([
    db
      .from("channel")
      .select("workspace_id, visibility, kind")
      .eq("id", message.channel_id)
      .is("deleted_at", null)
      .maybeSingle(),
    db
      .from("channel_member")
      .select("user_id")
      .eq("channel_id", message.channel_id)
      .eq("user_id", actorId)
      .maybeSingle(),
  ]);
  if (channel.error) throw channel.error;
  if (member.error) throw member.error;
  if (!channel.data) return { ...decideThread(action, none), channelId: message.channel_id };

  const { data: role, error: roleError } = await db
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", channel.data.workspace_id)
    .eq("user_id", actorId)
    .maybeSingle();
  if (roleError) throw roleError;

  const facts = {
    channel: {
      workspaceId: channel.data.workspace_id,
      visibility: channel.data.visibility,
      kind: channel.data.kind as ChannelKind,
    },
    isChannelMember: member.data !== null,
    role: role?.role ?? null,
  };
  return {
    ...decideThread(action, {
      message: {
        deleted: message.deleted_at !== null,
        topLevel: message.parent_id === null,
        system: message.kind !== "user",
        replyCount: message.reply_count,
      },
      workspaceId: channel.data.workspace_id,
      role: facts.role,
      canReadChannel: canReadChannel(facts),
      isChannelMember: facts.isChannelMember,
    }),
    channelId: message.channel_id,
  };
}
