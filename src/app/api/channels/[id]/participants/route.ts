import { NextResponse } from "next/server";
import { z } from "zod";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { ApiFailure } from "@/lib/api/errors";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeAddParticipants } from "@/lib/authz/authorize";
import { channelIdFrom, knownCode } from "@/lib/channels/actions";
import { ChannelView } from "@/lib/contracts/channels";
import { AddParticipantsBody } from "@/lib/contracts/direct-messages";
import type { ErrorCode } from "@/lib/contracts/errors";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3a · POST /api/channels/:id/participants { userIds } → 201 ChannelView (AC-43,
// AC-44). Only a participant of a group can add; anyone else, an admin included, gets
// channel_not_found (AC-45). Order: requireUser → Zod → authorizeAddParticipants → on deny
// writeAudit(dm.denied) + apiError → rpc('add_dm_participants'), which audits each person added.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/participants">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);
    const input = await parseBody(request, AddParticipantsBody);

    const db = createServiceClient();
    const deny = async (code: ErrorCode, workspaceId: string | null) => {
      if (workspaceId)
        await writeAudit(db, {
          workspaceId,
          actorId: user.id,
          action: "dm.denied",
          outcome: "denied",
          targetType: "channel",
          targetId: channelId,
          channelId,
          reason: code,
          requestId,
          request,
          metadata: { operation: "add", people: input.userIds.length },
        });
      return new ApiFailure(code);
    };

    const decision = await authorizeAddParticipants(db, user.id, {
      channelId,
      userIds: input.userIds,
    });
    if (!decision.allowed) throw await deny(decision.code, decision.workspaceId);

    const { data, error } = await db.rpc("add_dm_participants", {
      p_actor: user.id,
      p_channel: channelId,
      p_users: input.userIds,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw await deny(knownCode(result.code), decision.workspaceId);
    return NextResponse.json(result.channel, { status: 201 });
  },
);
