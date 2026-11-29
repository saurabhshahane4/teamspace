import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5a · PUT and DELETE /api/channels/:id/mute → 204 (AC-53). Handler order is
// security rule 1: requireUser → Zod (the id) → authorize("channel.mute") → on deny writeAudit
// ("channel.mute_denied") + apiError → rpc('set_channel_mute'). Both are idempotent. The mute row
// triggers `mute.changed` on the caller's own topic.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), changed: z.boolean() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export function muteRoute(muted: boolean) {
  return mutation<RouteContext<"/api/channels/[id]/mute">>(
    async (request, { requestId, supabase }, { params }) => {
      const user = await requireUser(supabase);
      const channelId = await channelIdFrom(params);

      const db = createServiceClient();
      await authorizeChannelWrite(db, {
        user,
        action: "channel.mute",
        channelId,
        auditAction: "channel.mute_denied",
        requestId,
        request,
      });

      const { data, error } = await db.rpc("set_channel_mute", {
        p_actor: user.id,
        p_channel: channelId,
        p_muted: muted,
      });
      if (error) throw error;
      const result = RpcResult.parse(data);
      if (!result.ok) throw new ApiFailure(knownCode(result.code));
      return new NextResponse(null, { status: 204 });
    },
  );
}
