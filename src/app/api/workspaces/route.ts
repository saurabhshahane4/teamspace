import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideWorkspace } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { CreateWorkspaceBody, Workspace } from "@/lib/contracts/workspaces";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.2 · POST /api/workspaces { name } → 201 Workspace (AC-04, AC-39).
// create_workspace makes the caller the workspace's only admin and its last workspace (AC-03).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), workspace: Workspace }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, CreateWorkspaceBody);

  // Any signed-in user may create one; there's no workspace to audit a denial against.
  const decision = decideWorkspace("workspace.create", null);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("create_workspace", {
    p_actor: user.id,
    p_name: input.name,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) {
    if (result.code === "validation_failed")
      throw new ApiFailure("validation_failed", { fields: { name: "Use 1–80 characters." } });
    throw new ApiFailure(knownCode(result.code));
  }
  return NextResponse.json(result.workspace, { status: 201 });
});
