import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorize, type Action } from "@/lib/authz/authorize";
import type { AuditAction } from "@/lib/contracts/audit";
import { ERRORS, type ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

/** The `:id` of a channel route; an id that isn't a uuid can't name a channel. */
export async function channelIdFrom(params: Promise<{ id: string }>): Promise<string> {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) throw new ApiFailure("channel_not_found");
  return id.data;
}

/**
 * `authorize()` for a channel write; on deny writes the audit row (security rule 1, ADR-0005)
 * and answers with the decision's code. Returns the channel's workspace id when allowed.
 */
export async function authorizeChannelWrite(
  db: SupabaseClient<Database>,
  {
    user,
    action,
    channelId,
    auditAction,
    requestId,
    request,
  }: {
    user: User;
    action: Action;
    channelId: string;
    auditAction: AuditAction;
    requestId: string;
    request: NextRequest;
  },
): Promise<string> {
  const decision = await authorize(db, user.id, action, { channelId });
  if (decision.allowed) return decision.workspaceId;
  if (decision.workspaceId) {
    await writeAudit(db, {
      workspaceId: decision.workspaceId,
      actorId: user.id,
      action: auditAction,
      outcome: "denied",
      targetType: "channel",
      targetId: channelId,
      channelId,
      reason: decision.code,
      requestId,
      request,
    });
  }
  throw new ApiFailure(decision.code);
}

/** The `{ ok: false, code }` of a write function, as an API error code. */
export function knownCode(code: string): ErrorCode {
  return code in ERRORS ? (code as ErrorCode) : "internal_error";
}
