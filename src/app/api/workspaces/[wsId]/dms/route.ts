import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeStartDm } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { ChannelView } from "@/lib/contracts/channels";
import { StartDmBody } from "@/lib/contracts/direct-messages";
import type { ErrorCode } from "@/lib/contracts/errors";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3a · POST /api/workspaces/:wsId/dms { userIds } → 201 ChannelView (new), or 200
// with the existing one-to-one (AC-42, AC-43, AC-44). Handler order is security rule 1:
// requireUser → Zod → authorizeStartDm → on deny writeAudit + apiError → rpc('start_dm').
// start_dm audits the creation itself (dm.created); a refusal is audited here as dm.denied, with the
// workspace as the place to put it, except for someone outside it (nothing to audit against).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), created: z.boolean(), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/workspaces/[wsId]/dms">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const wsId = z.uuid().safeParse((await params).wsId);
    if (!wsId.success) throw new ApiFailure("workspace_not_found");
    const workspaceId = wsId.data;
    const input = await parseBody(request, StartDmBody);

    const db = createServiceClient();
    const deny = async (code: ErrorCode, auditWorkspaceId: string | null) => {
      if (auditWorkspaceId)
        await writeAudit(db, {
          workspaceId: auditWorkspaceId,
          actorId: user.id,
          action: "dm.denied",
          outcome: "denied",
          targetType: "channel",
          reason: code,
          requestId,
          request,
          metadata: { operation: "start", people: input.userIds.length },
        });
      return new ApiFailure(code);
    };

    const decision = await authorizeStartDm(db, user.id, { workspaceId, userIds: input.userIds });
    if (!decision.allowed) throw await deny(decision.code, decision.workspaceId);

    const { data, error } = await db.rpc("start_dm", {
      p_actor: user.id,
      p_workspace: workspaceId,
      p_users: input.userIds,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) {
      const code = knownCode(result.code);
      throw await deny(code, code === "workspace_not_found" ? null : workspaceId);
    }
    return NextResponse.json(result.channel, { status: result.created ? 201 : 200 });
  },
);
