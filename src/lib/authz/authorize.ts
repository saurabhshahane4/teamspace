import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

// ADR-0004 layer 2: every write asks authorize() first. The write SQL functions check again
// inside their transaction. Slice 0 has one action; Slice 1 adds the PRD §2.2 matrix.

export type Action = "channel.post";

export type Decision =
  | { allowed: true; workspaceId: string }
  | { allowed: false; code: ErrorCode; workspaceId: string | null };

export interface ChannelFacts {
  /** null when the channel doesn't exist or is deleted. */
  channel: { workspaceId: string } | null;
  isChannelMember: boolean;
  /** The actor's role in the channel's workspace; null when not a member of it. */
  role: WorkspaceRole | null;
}

/** The decision for an action, from facts already loaded. Pure, so it's unit tested. */
export function decide(action: Action, facts: ChannelFacts): Decision {
  switch (action) {
    case "channel.post": {
      if (!facts.channel) return { allowed: false, code: "channel_not_found", workspaceId: null };
      const workspaceId = facts.channel.workspaceId;
      if (facts.isChannelMember) return { allowed: true, workspaceId };
      // Guests and outsiders may not learn a channel exists (ADR-0004 A12).
      if (facts.role === null || facts.role === "guest")
        return { allowed: false, code: "channel_not_found", workspaceId };
      return { allowed: false, code: "not_a_member", workspaceId };
    }
  }
}

/**
 * Loads the facts with the service client (it must see channels the actor can't) and decides.
 */
export async function authorize(
  db: SupabaseClient<Database>,
  actorId: string,
  action: Action,
  resource: { channelId: string },
): Promise<Decision> {
  const { data: channel, error } = await db
    .from("channel")
    .select("workspace_id")
    .eq("id", resource.channelId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!channel) return decide(action, { channel: null, isChannelMember: false, role: null });

  const [member, workspaceMember] = await Promise.all([
    db
      .from("channel_member")
      .select("user_id")
      .eq("channel_id", resource.channelId)
      .eq("user_id", actorId)
      .maybeSingle(),
    db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", channel.workspace_id)
      .eq("user_id", actorId)
      .maybeSingle(),
  ]);
  if (member.error) throw member.error;
  if (workspaceMember.error) throw workspaceMember.error;

  return decide(action, {
    channel: { workspaceId: channel.workspace_id },
    isChannelMember: Boolean(member.data),
    role: workspaceMember.data?.role ?? null,
  });
}
