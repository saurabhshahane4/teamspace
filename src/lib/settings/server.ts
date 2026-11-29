import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { writeAudit, type AuditEntry } from "@/lib/audit/writeAudit";
import {
  authorizeWorkspaceAdmin,
  authorizeWorkspaceMember,
  type WorkspaceAdminAction,
} from "@/lib/authz/workspace-admin";
import type { AuditAction } from "@/lib/contracts/audit";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

// Shared by the workspace and member routes (docs/api.md §3.2). Handler order is security rule 1:
// requireUser → Zod → authorize → on deny writeAudit + apiError → rpc.

type Db = SupabaseClient<Database>;

/** A workspace id from a path; anything that isn't a uuid is a workspace nobody can know. */
export function parseWorkspaceId(raw: string): string {
  const id = z.uuid().safeParse(raw);
  if (!id.success) throw new ApiFailure("workspace_not_found");
  return id.data;
}

interface DenyContext {
  db: Db;
  userId: string;
  requestId: string;
  request: Request;
  workspaceId: string;
  audit: Extract<AuditAction, "workspace.denied" | "member.denied">;
  targetType: AuditEntry["targetType"];
  targetId?: string | null;
  metadata?: AuditEntry["metadata"];
}

/** Audits a denial against the workspace (when it has an id to audit against) and returns the failure. */
export async function denial(ctx: DenyContext, code: ErrorCode, workspaceId = ctx.workspaceId) {
  if (workspaceId)
    await writeAudit(ctx.db, {
      workspaceId,
      actorId: ctx.userId,
      action: ctx.audit,
      outcome: "denied",
      targetType: ctx.targetType,
      targetId: ctx.targetId ?? workspaceId,
      reason: code,
      requestId: ctx.requestId,
      request: ctx.request,
      metadata: ctx.metadata,
    });
  return new ApiFailure(code);
}

/** Admin only: throws the audited failure for anyone else. */
export async function requireAdmin(ctx: DenyContext, action: WorkspaceAdminAction) {
  const decision = await authorizeWorkspaceAdmin(ctx.db, ctx.userId, action, {
    workspaceId: ctx.workspaceId,
  });
  if (decision.allowed) return;
  throw await denial(ctx, decision.code, decision.workspaceId ?? "");
}

/** Any live member: throws `member_deactivated` or `workspace_not_found` otherwise (nothing audited). */
export async function requireMember(db: Db, userId: string, workspaceId: string) {
  const decision = await authorizeWorkspaceMember(db, userId, { workspaceId });
  if (!decision.allowed) throw new ApiFailure(decision.code);
}

/** What the member functions answer: the new state, or a code. */
export const MemberRpcResult = z.union([
  z.object({ ok: z.literal(true), role: z.string().optional(), status: z.string().optional() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);
