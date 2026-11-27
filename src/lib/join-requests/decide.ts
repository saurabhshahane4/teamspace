import "server-only";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeJoinRequest, type JoinRequestAction } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { JoinRequest } from "@/lib/contracts/channels";
import type { ErrorCode } from "@/lib/contracts/errors";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.4 · POST /api/join-requests/:id/approve and /decline → 200 JoinRequest (AC-33,
// AC-34, AC-14 (5)). Handler order (security rule 1): requireUser → id → authorizeJoinRequest →
// on deny writeAudit + apiError → rpc('decide_join_request'), which checks again and audits the
// decision. Refusals from the function are audited too (slice-7.md Q-S7-8); an outsider isn't,
// since there's no workspace to audit against.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), joinRequest: JoinRequest }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

type Route = { params: Promise<{ id: string }> };

export function decideJoinRequestRoute(action: JoinRequestAction) {
  const approve = action === "join_request.approve";
  const auditAction = approve ? "join_request.approved" : "join_request.declined";

  return mutation<Route>(async (request: NextRequest, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("join_request_not_found");

    const db = createServiceClient();
    const decision = await authorizeJoinRequest(db, user.id, action, { requestId: id.data });

    const deny = async (code: ErrorCode) => {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: auditAction,
          outcome: "denied",
          targetType: "member",
          targetId: decision.requesterId,
          channelId: decision.channelId,
          reason: code,
          requestId,
          request,
          metadata: { joinRequestId: id.data },
        });
      return new ApiFailure(code);
    };

    if (!decision.allowed) throw await deny(decision.code);

    const { data, error } = await db.rpc("decide_join_request", {
      p_actor: user.id,
      p_request: id.data,
      p_approve: approve,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw await deny(knownCode(result.code));
    return NextResponse.json(result.joinRequest);
  });
}
