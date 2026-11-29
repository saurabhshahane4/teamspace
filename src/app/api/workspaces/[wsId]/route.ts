import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { knownCode } from "@/lib/channels/actions";
import { RenameWorkspaceBody } from "@/lib/contracts/settings";
import { denial, parseWorkspaceId, requireAdmin } from "@/lib/settings/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.2 · PATCH /api/workspaces/:wsId { name } → 200 { name } (AC-70). Handler order is
// security rule 1: requireUser → Zod → authorize (admins only) → on deny writeAudit + apiError →
// rpc('rename_workspace'). The database trigger sends workspace.renamed to everyone on the topic.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), name: z.string() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

type Route = { params: Promise<{ wsId: string }> };

export const PATCH = mutation<Route>(async (request, { requestId, supabase }, { params }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, RenameWorkspaceBody);
  const workspaceId = parseWorkspaceId((await params).wsId);

  const db = createServiceClient();
  const ctx = {
    db,
    userId: user.id,
    requestId,
    request,
    workspaceId,
    audit: "workspace.denied" as const,
    targetType: "workspace" as const,
  };
  await requireAdmin(ctx, "workspace.rename");

  const { data, error } = await db.rpc("rename_workspace", {
    p_actor: user.id,
    p_workspace: workspaceId,
    p_name: input.name,
    p_request_id: requestId,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) {
    const code = knownCode(result.code);
    if (code === "forbidden_role") throw await denial(ctx, code);
    throw new ApiFailure(
      code,
      code === "validation_failed" ? { fields: { name: "Check the name." } } : {},
    );
  }
  return NextResponse.json({ name: result.name });
});
