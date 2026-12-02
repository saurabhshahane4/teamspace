import type { SupabaseClient } from "@supabase/supabase-js";
import type { Decision } from "@/lib/authz/authorize";
import type { ChannelKind } from "@/lib/contracts/channels";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import type { Database } from "@/lib/supabase/database.types";

// Slice 15 · authorize() for managing a channel's invite links (PRD §2.2, ADR-0022; AC-73, AC-74).
// create_invite_link and revoke_invite_link check the same rule again inside their transaction
// (ADR-0004). Using a link has no authorize() step: holding a valid token is the permission, and
// the SQL functions check it.

type Db = SupabaseClient<Database>;

export type InviteLinkAction = "invite_link.create" | "invite_link.revoke";

export interface InviteLinkFacts {
  /** The channel (create) or the link's channel (revoke); null when missing or deleted. */
  target: { workspaceId: string; kind: ChannelKind } | null;
  /** The actor's role in that workspace; null when not a member of it. */
  role: WorkspaceRole | null;
}

/**
 * Admins only, in channels only. A member or guest is denied against the workspace, so the denial
 * is audited; an outsider, a direct message or a missing target answers not-found and isn't.
 */
export function decideInviteLink(action: InviteLinkAction, facts: InviteLinkFacts): Decision {
  const notFound = action === "invite_link.create" ? "channel_not_found" : "invite_link_not_found";
  const { target, role } = facts;
  if (!target || role === null || target.kind !== "channel")
    return { allowed: false, code: notFound, workspaceId: null };
  if (role !== "admin")
    return { allowed: false, code: "forbidden_role", workspaceId: target.workspaceId };
  return { allowed: true, workspaceId: target.workspaceId };
}

async function roleIn(db: Db, actorId: string, workspaceId: string) {
  const { data, error } = await db
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", actorId)
    .maybeSingle();
  if (error) throw error;
  return data?.role ?? null;
}

/** `authorize()` for `POST /api/channels/:id/invite-links`. */
export async function authorizeCreateInviteLink(
  db: Db,
  actorId: string,
  resource: { channelId: string },
): Promise<Decision> {
  const { data, error } = await db
    .from("channel")
    .select("workspace_id, kind")
    .eq("id", resource.channelId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  const target = data ? { workspaceId: data.workspace_id, kind: data.kind } : null;
  const role = target ? await roleIn(db, actorId, target.workspaceId) : null;
  return decideInviteLink("invite_link.create", { target, role });
}

/** `authorize()` for `POST /api/invite-links/:id/revoke`. */
export async function authorizeRevokeInviteLink(
  db: Db,
  actorId: string,
  resource: { linkId: string },
): Promise<Decision & { channelId?: string }> {
  const { data, error } = await db
    .from("channel_invite_link")
    .select("workspace_id, channel_id")
    .eq("id", resource.linkId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { allowed: false, code: "invite_link_not_found", workspaceId: null };
  const role = await roleIn(db, actorId, data.workspace_id);
  // A link only ever points at a channel (create_invite_link refuses direct messages).
  const decision = decideInviteLink("invite_link.revoke", {
    target: { workspaceId: data.workspace_id, kind: "channel" },
    role,
  });
  return { ...decision, channelId: data.channel_id };
}
