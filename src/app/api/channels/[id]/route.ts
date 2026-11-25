import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { query, requireUser } from "@/lib/api/handler";
import { channelIdFrom, knownCode } from "@/lib/channels/actions";
import { ChannelView } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3 · GET /api/channels/:id → ChannelView (AC-07, AC-11, AC-37; ADR-0004 A12).
// channel_preview decides what the caller may see: a non-member of a private channel gets its
// name and lock only; a guest or outsider gets 404 channel_not_found.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const GET = query<RouteContext<"/api/channels/[id]">>(
  async (_request, { supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);

    const { data, error } = await createServiceClient().rpc("channel_preview", {
      p_actor: user.id,
      p_channel: channelId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json(result.channel);
  },
);
