import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit/writeAudit";
import type { AuditAction } from "@/lib/contracts/audit";
import type { Database } from "@/lib/supabase/database.types";
import { supabaseEnv } from "@/lib/supabase/env";

// Account settings on the server (docs/api.md §3.1; docs/plans/slice-14.md Q-S14-14). Supabase's
// `updateUser` doesn't ask for the old password, so the route verifies it first. Nothing here
// logs, stores or audits a password.

type Db = SupabaseClient<Database>;

export const PASSWORD_FAILURES_PER_WINDOW = 5;
export const PASSWORD_WINDOW_MINUTES = 15;

/**
 * True when `password` is the person's current one. A throwaway client signs in once and keeps no
 * session (and ends the one it made), so nothing in the caller's cookies changes. Null when Auth
 * itself is throttling sign-ins.
 */
export async function verifyCurrentPassword(
  email: string,
  password: string,
): Promise<boolean | null> {
  const { url, anonKey } = supabaseEnv();
  const client = createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.status === 429) return null;
    if (error.status !== undefined && error.status >= 400 && error.status < 500) return false;
    throw error;
  }
  if (data.session) await client.auth.signOut({ scope: "local" });
  return true;
}

/** The workspaces a person belongs to: account events are audited in each (the log is per workspace). */
async function workspacesOf(db: Db, userId: string): Promise<string[]> {
  const { data, error } = await db
    .from("workspace_member")
    .select("workspace_id")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map((row) => row.workspace_id);
}

/** One audit row per workspace for an account event, sharing the request id. */
export async function auditAccount(
  db: Db,
  entry: {
    userId: string;
    action: Extract<
      AuditAction,
      "account.password_changed" | "account.password_failed" | "account.sessions_revoked"
    >;
    outcome: "allowed" | "denied";
    reason?: string;
    requestId: string;
    request: Request;
  },
) {
  for (const workspaceId of await workspacesOf(db, entry.userId))
    await writeAudit(db, {
      workspaceId,
      actorId: entry.userId,
      action: entry.action,
      outcome: entry.outcome,
      targetType: "account",
      targetId: entry.userId,
      reason: entry.reason,
      requestId: entry.requestId,
      request: entry.request,
    });
}

/**
 * Seconds until the person may try again, or 0. Wrong passwords in the last 15 minutes come from
 * the audit log (one per request id, however many workspaces logged it); five stop the next try.
 */
export async function passwordRetryAfter(
  db: Db,
  userId: string,
  now = Date.now(),
): Promise<number> {
  const windowMs = PASSWORD_WINDOW_MINUTES * 60_000;
  const { data, error } = await db
    .from("audit_event")
    .select("request_id, occurred_at")
    .eq("actor_id", userId)
    .eq("action", "account.password_failed")
    .eq("reason", "invalid_credentials")
    .gte("occurred_at", new Date(now - windowMs).toISOString())
    .order("occurred_at", { ascending: true })
    .limit(200);
  if (error) throw error;
  const failures = new Map<string, number>();
  for (const row of data ?? [])
    failures.set(row.request_id ?? row.occurred_at, Date.parse(row.occurred_at));
  if (failures.size < PASSWORD_FAILURES_PER_WINDOW) return 0;
  const oldest = Math.min(...failures.values());
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}
