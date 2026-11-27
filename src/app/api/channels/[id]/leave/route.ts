import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3 · POST /api/channels/:id/leave → 204 (AC-10, AC-15).
// leave_channel deletes the membership and writes channel.left; messages keep their author.
const RpcResult = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/leave">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);

    const db = createServiceClient();
    await authorizeChannelWrite(db, {
      user,
      action: "channel.leave",
      channelId,
      auditAction: "channel.left",
      requestId,
      request,
    });

    const { data, error } = await db.rpc("leave_channel", {
      p_actor: user.id,
      p_channel: channelId,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  },
);
