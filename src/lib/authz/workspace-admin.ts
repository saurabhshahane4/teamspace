import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import type { Decision } from "@/lib/authz/authorize";
import type { Database } from "@/lib/supabase/database.types";

// Slice 14 · authorize() for the workspace and member routes (docs/api.md §3.2, PRD §2.2; AC-70,
// AC-71). The functions behind them check the same rule again inside their transaction (ADR-0004).

type Db = SupabaseClient<Database>;

/** What the routes may do in a workspace. */
export type WorkspaceAdminAction = "workspace.rename" | "members.list" | "member.update";

/** What is known about the actor in the workspace. */
export interface WorkspaceStanding {
  /** The actor's role among the live members; null when not one. */
  role: WorkspaceRole | null;
  /** The actor has a deactivated row in the workspace. */
  deactivated: boolean;
}

/**
 * Admins only. A member or guest is denied against the workspace, so the denial is audited; a
 * deactivated person is denied the same way (an attempt after losing access is worth a row); an
 * outsider may not learn the workspace exists, so nothing is audited against it.
 */
export function decideWorkspaceAdmin(
  _action: WorkspaceAdminAction,
  workspaceId: string,
  standing: WorkspaceStanding,
): Decision {
  if (standing.role === "admin") return { allowed: true, workspaceId };
  if (standing.role !== null) return { allowed: false, code: "forbidden_role", workspaceId };
  if (standing.deactivated) return { allowed: false, code: "member_deactivated", workspaceId };
  return { allowed: false, code: "workspace_not_found", workspaceId: null };
}

/** Any live member; a deactivated person is told why (the heartbeat, Q-S14-7). */
export function decideWorkspaceMember(workspaceId: string, standing: WorkspaceStanding): Decision {
  if (standing.role !== null) return { allowed: true, workspaceId };
  if (standing.deactivated) return { allowed: false, code: "member_deactivated", workspaceId };
  return { allowed: false, code: "workspace_not_found", workspaceId: null };
}

async function loadStanding(
  db: Db,
  actorId: string,
  workspaceId: string,
): Promise<WorkspaceStanding> {
  // In this order, and one after the other: a deactivation moves the row in one transaction, so a
  // live row that is gone means the deactivated row is already there. Read together, the two
  // queries could straddle the move and see neither.
  const live = await db
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", actorId)
    .maybeSingle();
  if (live.error) throw live.error;
  if (live.data) return { role: live.data.role, deactivated: false };
  const dead = await db
    .from("workspace_member_deactivated")
    .select("user_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", actorId)
    .maybeSingle();
  if (dead.error) throw dead.error;
  return { role: null, deactivated: dead.data !== null };
}

export async function authorizeWorkspaceAdmin(
  db: Db,
  actorId: string,
  action: WorkspaceAdminAction,
  resource: { workspaceId: string },
): Promise<Decision> {
  return decideWorkspaceAdmin(
    action,
    resource.workspaceId,
    await loadStanding(db, actorId, resource.workspaceId),
  );
}

export async function authorizeWorkspaceMember(
  db: Db,
  actorId: string,
  resource: { workspaceId: string },
): Promise<Decision> {
  return decideWorkspaceMember(
    resource.workspaceId,
    await loadStanding(db, actorId, resource.workspaceId),
  );
}
