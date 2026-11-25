import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { ChannelView } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3 · POST /api/channels/:id/join → 200 ChannelView (AC-06, AC-14 (6)).
// A private join is admin-only; join_channel writes channel.admin_joined in the same transaction.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/join">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);

    const db = createServiceClient();
    await authorizeChannelWrite(db, {
      user,
      action: "channel.join",
      channelId,
      auditAction: "channel.admin_joined",
      requestId,
      request,
    });

    const { data, error } = await db.rpc("join_channel", {
      p_actor: user.id,
      p_channel: channelId,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json(result.channel);
  },
);
