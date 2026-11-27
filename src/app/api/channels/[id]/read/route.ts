import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { MarkReadBody } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3 · POST /api/channels/:id/read { seq } → 204 (AC-27, ADR-0008). mark_read only
// moves last_read_seq forward and never past the channel's last_seq (Q-S6-3); its trigger sends
// read_state.updated to user:{id}. A non-member's call is a denial, audited as
// channel.read_denied (docs/plans/slice-6.md Q-S6-4).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), lastReadSeq: z.number().int() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/read">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);
    const input = await parseBody(request, MarkReadBody);

    const db = createServiceClient();
    await authorizeChannelWrite(db, {
      user,
      action: "channel.mark_read",
      channelId,
      auditAction: "channel.read_denied",
      requestId,
      request,
    });

    const { data, error } = await db.rpc("mark_read", {
      p_actor: user.id,
      p_channel: channelId,
      p_seq: input.seq,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  },
);
