import "server-only";
import type { User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { writeAudit } from "@/lib/audit/writeAudit";
import type { Decision } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { ChangedResult, SectionResult, type SidebarSection } from "@/lib/contracts/sidebar";
import type { createServiceClient } from "@/lib/supabase/service";

// Slice 17 (docs/api.md §3.5c) · shared steps of the sidebar routes. Handler order is security
// rule 1: requireUser → Zod → authorize → on deny writeAudit("sidebar.denied") + apiError → rpc.

type Db = ReturnType<typeof createServiceClient>;

/** The `:id` or `:wsId` of a route; an id that isn't a uuid names nothing. */
export async function idFrom<K extends string>(
  params: Promise<Record<K, string>>,
  key: K,
  notFound: "channel_not_found" | "section_not_found" | "workspace_not_found",
): Promise<string> {
  const id = z.uuid().safeParse((await params)[key]);
  if (!id.success) throw new ApiFailure(notFound);
  return id.data;
}

/** On deny: the audit row (when the actor is in the workspace) and the decision's error. */
export async function denyUnlessAllowed(
  db: Db,
  decision: Decision,
  {
    user,
    requestId,
    request,
    targetType,
    targetId,
    channelId,
    operation,
  }: {
    user: User;
    requestId: string;
    request: NextRequest;
    targetType: "channel" | "workspace" | "sidebar_section";
    targetId: string;
    channelId?: string;
    /** What was refused, for the audit row's metadata: star, unstar, move, create, … */
    operation: string;
  },
): Promise<string> {
  if (decision.allowed) return decision.workspaceId;
  if (decision.workspaceId)
    await writeAudit(db, {
      workspaceId: decision.workspaceId,
      actorId: user.id,
      action: "sidebar.denied",
      outcome: "denied",
      targetType,
      targetId,
      channelId: channelId ?? null,
      reason: decision.code,
      requestId,
      request,
      metadata: { operation },
    });
  throw new ApiFailure(decision.code);
}

/** A write function's result for an idempotent change; throws its error code. */
export function expectChanged(data: unknown) {
  const result = ChangedResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
}

/** A write function's result for a section; throws its error code. */
export function expectSection(data: unknown): SidebarSection {
  const result = SectionResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return result.section;
}
