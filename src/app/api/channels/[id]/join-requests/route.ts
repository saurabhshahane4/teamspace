import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { JoinRequest } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.4 · POST /api/channels/:id/join-requests → 201 JoinRequest (AC-32, AC-33).
// request_join re-checks everything and writes join_request.created; its trigger tells the
// channel's members (join_request.created on channel:{id}, ids only). Every refusal is audited,
// including the function's own (request_pending, request_cooldown, rate_limited: slice-7.md Q-S7-8).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), joinRequest: JoinRequest }),
  z.object({ ok: z.literal(false), code: z.string(), retryAfter: z.number().int().optional() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/join-requests">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);

    const db = createServiceClient();
    const workspaceId = await authorizeChannelWrite(db, {
      user,
      action: "channel.request_join",
      channelId,
      auditAction: "join_request.created",
      requestId,
      request,
    });

    const { data, error } = await db.rpc("request_join", {
      p_actor: user.id,
      p_channel: channelId,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) {
      const code = knownCode(result.code);
      await writeAudit(db, {
        workspaceId,
        actorId: user.id,
        action: "join_request.created",
        outcome: "denied",
        targetType: "channel",
        targetId: channelId,
        channelId,
        reason: code,
        requestId,
        request,
      });
      // request_cooldown and rate_limited say when to try again (docs/api.md §2).
      throw new ApiFailure(code, { retryAfter: result.retryAfter });
    }
    return NextResponse.json(result.joinRequest, { status: 201 });
  },
);
