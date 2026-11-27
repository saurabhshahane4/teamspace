import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { authorizeOpenWorkspace } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.2 · POST /api/workspaces/:wsId/open → 204 (AC-03). Sets last_workspace_id
// through open_workspace (Q-S4-4). A workspace the caller isn't in is 404 workspace_not_found;
// that's not audited, since the caller has no workspace to log it against.
const RpcResult = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/workspaces/[wsId]/open">>(
  async (_request, { supabase }, { params }) => {
    const user = await requireUser(supabase);
    const wsId = z.uuid().safeParse((await params).wsId);
    if (!wsId.success) throw new ApiFailure("workspace_not_found");

    const db = createServiceClient();
    const decision = await authorizeOpenWorkspace(db, user.id, { workspaceId: wsId.data });
    if (!decision.allowed) throw new ApiFailure(decision.code);

    const { data, error } = await db.rpc("open_workspace", {
      p_actor: user.id,
      p_workspace: wsId.data,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  },
);
