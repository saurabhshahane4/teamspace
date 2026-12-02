import type { SupabaseClient } from "@supabase/supabase-js";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";
import { authorizeMark, type Decision } from "./authorize";

// ADR-0004 layer 2 for Slice 19 (PRD §2.2 "Schedule a message", "Set a reminder"; AC-93, AC-94).
// Scheduling a message is `channel.post` (authorize()); these cover the rest. The SQL functions
// check the same again, and the timer checks posting again at send time (ADR-0025).

export type ScheduledAction = "scheduled.edit" | "scheduled.send" | "scheduled.delete";

export interface ScheduledFacts {
  /** null when the row doesn't exist. */
  row: { authorId: string; workspaceId: string } | null;
  /** The actor is a member of the row's workspace (so a denial can be audited there). */
  actorInWorkspace: boolean;
}

/**
 * A scheduled message belongs to its author alone: anyone else gets the answer for an unknown id
 * (it is private until it posts, AC-93). A denial names the workspace only for its members.
 */
export function decideScheduled(
  _action: ScheduledAction,
  actorId: string,
  facts: ScheduledFacts,
): Decision {
  if (!facts.row || facts.row.authorId !== actorId)
    return {
      allowed: false,
      code: "scheduled_not_found",
      workspaceId: facts.row && facts.actorInWorkspace ? facts.row.workspaceId : null,
    };
  return { allowed: true, workspaceId: facts.row.workspaceId };
}

type Db = SupabaseClient<Database>;

/** `authorize()` for a scheduled message: loads the row with the service client, then decides. */
export async function authorizeScheduled(
  db: Db,
  actorId: string,
  action: ScheduledAction,
  resource: { id: string },
): Promise<Decision & { channelId: string | null }> {
  const { data: row, error } = await db
    .from("scheduled_message")
    .select("author_id, workspace_id, channel_id")
    .eq("id", resource.id)
    .maybeSingle();
  if (error) throw error;
  let actorInWorkspace = false;
  if (row && row.author_id !== actorId) {
    const member = await db
      .from("workspace_member")
      .select("user_id")
      .eq("workspace_id", row.workspace_id)
      .eq("user_id", actorId)
      .maybeSingle();
    if (member.error) throw member.error;
    actorInWorkspace = Boolean(member.data);
  }
  return {
    ...decideScheduled(action, actorId, {
      row: row ? { authorId: row.author_id, workspaceId: row.workspace_id } : null,
      actorInWorkspace,
    }),
    channelId: row?.channel_id ?? null,
  };
}

/**
 * Setting a reminder: anyone who can read a live user message may (PRD §2.2), the same rule as
 * saving it (AC-61), so it shares that decision: `message_not_found` for anything else (AC-37).
 */
export async function authorizeReminder(
  db: Db,
  actorId: string,
  resource: { messageId: string },
): Promise<Decision & { channelId: string | null }> {
  return authorizeMark(db, actorId, "saved.add", resource);
}

/** Codes from send_scheduled_now that mean the author can't post there any more (AC-93). */
export const LOST_ACCESS_CODES: readonly ErrorCode[] = ["channel_not_found", "not_a_member"];
