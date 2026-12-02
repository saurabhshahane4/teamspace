import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { writeAudit } from "@/lib/audit/writeAudit";
import { knownCode } from "@/lib/channels/actions";
import type { AuditAction } from "@/lib/contracts/audit";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

// Slice 19 route helpers (docs/api.md §3.5c). Every refusal, from authorize() or from the SQL
// function, is audited the same way before answering (security rule 1, Q-S13-18 pattern), without
// message text.

type Db = SupabaseClient<Database>;

export const ScheduledJson = z.object({
  id: z.uuid(),
  channelId: z.uuid(),
  parentId: z.uuid().nullable(),
  body: z.string(),
  sendAt: z.string(),
  status: z.enum(["pending", "sent", "failed"]),
  failureCode: z.string().nullable(),
  messageId: z.uuid().nullable(),
  createdAt: z.string(),
});

export const ReminderJson = z.object({
  id: z.uuid(),
  messageId: z.uuid(),
  channelId: z.uuid(),
  remindAt: z.string(),
  status: z.enum(["pending", "fired"]),
});

export const Refused = z.object({
  ok: z.literal(false),
  code: z.string(),
  retryAfter: z.number().int().nullable().optional(),
});

/** The `:id` of a route; an id that isn't a uuid names nothing. */
export async function idFrom(params: Promise<{ id: string }>, code: ErrorCode): Promise<string> {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) throw new ApiFailure(code);
  return id.data;
}

export interface Denial {
  db: Db;
  actorId: string;
  workspaceId: string | null;
  action: AuditAction;
  targetType: "scheduled_message" | "message" | "channel";
  targetId: string;
  channelId: string | null;
  requestId: string;
  request: NextRequest;
  operation: string;
}

/** Writes the audit row (when there is a workspace to put it in) and returns the error to throw. */
export async function deny(
  code: string,
  denial: Denial,
  retryAfter?: number | null,
): Promise<ApiFailure> {
  const known = knownCode(code);
  if (denial.workspaceId && known !== "rate_limited")
    await writeAudit(denial.db, {
      workspaceId: denial.workspaceId,
      actorId: denial.actorId,
      action: denial.action,
      outcome: "denied",
      targetType: denial.targetType,
      targetId: denial.targetId,
      channelId: denial.channelId,
      reason: known,
      requestId: denial.requestId,
      request: denial.request,
      metadata: { operation: denial.operation },
    });
  return new ApiFailure(known, retryAfter ? { retryAfter } : undefined);
}
