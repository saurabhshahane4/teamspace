import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { AddMemberBody } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3 · POST /api/channels/:id/members { userId } → 201 (AC-08, AC-14 (5)).
// add_channel_member writes channel.member_added; the trigger sends membership.changed.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), member: z.object({ channelId: z.uuid(), userId: z.uuid() }) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/members">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);
    const input = await parseBody(request, AddMemberBody);

    const db = createServiceClient();
    await authorizeChannelWrite(db, {
      user,
      action: "channel.add_member",
      channelId,
      auditAction: "channel.member_added",
      requestId,
      request,
    });

    const { data, error } = await db.rpc("add_channel_member", {
      p_actor: user.id,
      p_channel: channelId,
      p_user: input.userId,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json(result.member, { status: 201 });
  },
);
