import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

// ADR-0004 layer 2: every write asks authorize() first. The write SQL functions check again
// inside their transaction. Actions follow the PRD §2.2 matrix.

export type Action =
  | "channel.post"
  | "channel.read" // GET /api/channels/:id (preview): AC-07, AC-37
  | "channel.join" // AC-06, AC-14 (6)
  | "channel.add_member" // AC-08, AC-14 (5)
  | "channel.leave"; // AC-10, AC-15

export type Decision =
  | { allowed: true; workspaceId: string }
  | { allowed: false; code: ErrorCode; workspaceId: string | null };

export interface ChannelFacts {
  /** null when the channel doesn't exist or is deleted. */
  channel: { workspaceId: string; visibility: "public" | "private" } | null;
  isChannelMember: boolean;
  /** The actor's role in the channel's workspace; null when not a member of it. */
  role: WorkspaceRole | null;
}

/** The decision for an action, from facts already loaded. Pure, so it's unit tested. */
export function decide(action: Action, facts: ChannelFacts): Decision {
  if (!facts.channel) return { allowed: false, code: "channel_not_found", workspaceId: null };
  const { workspaceId, visibility } = facts.channel;
  const allow: Decision = { allowed: true, workspaceId };
  const deny = (code: ErrorCode): Decision => ({ allowed: false, code, workspaceId });

  // Guests and outsiders may not learn a channel exists unless they're in it (ADR-0004 A12, AC-37).
  if (facts.role === null || (facts.role === "guest" && !facts.isChannelMember))
    return deny("channel_not_found");

  switch (action) {
    case "channel.post":
      return facts.isChannelMember ? allow : deny("not_a_member");
    case "channel.read":
      // Members see the channel; others see a preview (name and lock for private channels).
      return allow;
    case "channel.join":
      if (facts.isChannelMember) return deny("already_member");
      // Private channels: admins only, and the join is logged (AC-14 (6), Q2).
      if (visibility === "private" && facts.role !== "admin") return deny("forbidden_role");
      return allow;
    case "channel.add_member":
      if (facts.role === "guest") return deny("forbidden_role"); // PRD §2.2: guests can't add
      if (facts.role === "admin") return allow;
      if (!facts.isChannelMember) return deny("not_a_member");
      // Data model §5 names channel members for private channels only; public is refused until
      // the spec says otherwise (docs/plans/progress.md, Slice 1 PR 2 note).
      return visibility === "private" ? allow : deny("forbidden_role");
    case "channel.leave":
      return facts.isChannelMember ? allow : deny("not_a_member");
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
    .select("workspace_id, visibility")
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
    channel: { workspaceId: channel.workspace_id, visibility: channel.visibility },
    isChannelMember: Boolean(member.data),
    role: workspaceMember.data?.role ?? null,
  });
}
