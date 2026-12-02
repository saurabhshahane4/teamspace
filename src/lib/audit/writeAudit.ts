import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuditAction } from "@/lib/contracts/audit";
import type { Database } from "@/lib/supabase/database.types";

export interface AuditEntry {
  workspaceId: string;
  actorId: string | null;
  action: AuditAction;
  outcome: "allowed" | "denied";
  targetType:
    | "channel"
    | "message"
    | "invitation"
    | "member"
    | "attachment"
    | "workspace"
    | "account"
    | "sidebar_section"
    | "scheduled_message";
  targetId?: string | null;
  channelId?: string | null;
  /** The error code, for denials. */
  reason?: string | null;
  requestId: string;
  request?: Request;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Appends a row to audit_event (ADR-0005) with the service client. Route handlers call it for
 * denials before answering; successful changes are audited inside their SQL function. No
 * message text goes in audit rows.
 */
export async function writeAudit(db: SupabaseClient<Database>, entry: AuditEntry) {
  const forwarded = entry.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const { error } = await db.from("audit_event").insert({
    workspace_id: entry.workspaceId,
    actor_id: entry.actorId,
    action: entry.action,
    outcome: entry.outcome,
    target_type: entry.targetType,
    target_id: entry.targetId ?? null,
    channel_id: entry.channelId ?? null,
    reason: entry.reason ?? null,
    request_id: entry.requestId,
    ip: forwarded || null,
    user_agent: entry.request?.headers.get("user-agent") ?? null,
    metadata: entry.metadata ?? {},
  });
  if (error) throw error;
}
