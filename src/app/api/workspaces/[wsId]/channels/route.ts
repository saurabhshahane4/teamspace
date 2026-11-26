import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeCreateChannel } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { ChannelView, CreateChannelBody } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.3 · POST /api/workspaces/:wsId/channels { name, visibility, topic? } → 201
// (AC-05, AC-35). create_channel makes the creator a member and writes channel.created in the
// same transaction; a refused create is audited here (security rule 1, ADR-0005).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/workspaces/[wsId]/channels">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const wsId = z.uuid().safeParse((await params).wsId);
    if (!wsId.success) throw new ApiFailure("forbidden_role");
    const workspaceId = wsId.data;
    const input = await parseBody(request, CreateChannelBody);

    const db = createServiceClient();
    const decision = await authorizeCreateChannel(db, user.id, { workspaceId });
    if (!decision.allowed) {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "channel.created",
          outcome: "denied",
          targetType: "channel",
          reason: decision.code,
          requestId,
          request,
        });
      throw new ApiFailure(decision.code);
    }

    const { data, error } = await db.rpc("create_channel", {
      p_actor: user.id,
      p_workspace: workspaceId,
      p_name: input.name,
      p_visibility: input.visibility,
      p_topic: input.topic,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json(result.channel, { status: 201 });
  },
);
