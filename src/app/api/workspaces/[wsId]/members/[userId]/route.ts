import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { MemberChangeBody } from "@/lib/contracts/settings";
import { knownCode } from "@/lib/channels/actions";
import { denial, MemberRpcResult, parseWorkspaceId, requireAdmin } from "@/lib/settings/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.2 · PATCH /api/workspaces/:wsId/members/:userId { role } or { status } →
// 200 { role, status } (AC-71). Handler order is security rule 1: requireUser → Zod → authorize
// (admins only) → on deny writeAudit + apiError → rpc('set_member_role' | 'set_member_status').
// The functions take the workspace's admin lock and refuse a change that leaves no admin
// (409 last_admin, audited inside); they audit every success.
type Route = { params: Promise<{ wsId: string; userId: string }> };

export const PATCH = mutation<Route>(async (request, { requestId, supabase }, { params }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, MemberChangeBody);
  const raw = await params;
  const workspaceId = parseWorkspaceId(raw.wsId);
  const target = z.uuid().safeParse(raw.userId);
  if (!target.success) throw new ApiFailure("workspace_not_found");

  const db = createServiceClient();
  const ctx = {
    db,
    userId: user.id,
    requestId,
    request,
    workspaceId,
    audit: "member.denied" as const,
    targetType: "member" as const,
    targetId: target.data,
    metadata: { operation: "role" in input ? "role" : "status" },
  };
  await requireAdmin(ctx, "member.update");

  const { data, error } =
    "role" in input
      ? await db.rpc("set_member_role", {
          p_actor: user.id,
          p_workspace: workspaceId,
          p_user: target.data,
          p_role: input.role,
          p_request_id: requestId,
        })
      : await db.rpc("set_member_status", {
          p_actor: user.id,
          p_workspace: workspaceId,
          p_user: target.data,
          p_active: input.status === "active",
          p_request_id: requestId,
        });
  if (error) throw error;
  const result = MemberRpcResult.parse(data);
  if (!result.ok) {
    if (result.code === "not_found") throw new ApiFailure("workspace_not_found");
    const code = knownCode(result.code);
    if (code === "forbidden_role") throw await denial(ctx, code);
    if (code === "validation_failed")
      throw new ApiFailure(code, {
        fields:
          "role" in input
            ? { role: "A guest's role can't be changed here." }
            : { userId: "You can't deactivate yourself. Ask another admin." },
      });
    throw new ApiFailure(code);
  }
  return NextResponse.json({ role: result.role, status: result.status });
});
