import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorize } from "@/lib/authz/authorize";
import { checkTimerTime, ScheduleMessageBody } from "@/lib/contracts/timers";
import { createServiceClient } from "@/lib/supabase/service";
import { deny, Refused, ScheduledJson } from "@/lib/timers/server";

// docs/api.md §3.5e · POST /api/scheduled { channelId, parentId?, body, sendAt, requestId } → 201
// ScheduledMessage (200 with the same one when requestId repeats). AC-93. Handler order is security
// rule 1: requireUser → Zod → authorize("channel.post") → on deny writeAudit("scheduled.denied") +
// apiError → rpc("schedule_message"). Posting is checked again when it sends (ADR-0025).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), created: z.boolean(), scheduled: ScheduledJson }),
  Refused,
]);

export const POST = mutation(async (request, { requestId, supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, ScheduleMessageBody);
  const problem = checkTimerTime(Date.parse(input.sendAt), Date.now());
  if (problem) throw new ApiFailure("validation_failed", { fields: { sendAt: problem } });

  const db = createServiceClient();
  const denial = {
    db,
    actorId: user.id,
    action: "scheduled.denied" as const,
    targetType: "channel" as const,
    targetId: input.channelId,
    channelId: input.channelId,
    requestId,
    request,
    operation: "schedule",
  };
  const decision = await authorize(db, user.id, "channel.post", { channelId: input.channelId });
  if (!decision.allowed)
    throw await deny(decision.code, { ...denial, workspaceId: decision.workspaceId });

  const { data, error } = await db.rpc("schedule_message", {
    p_actor: user.id,
    p_channel: input.channelId,
    p_parent: (input.parentId ?? null) as string,
    p_body: input.body,
    p_send_at: input.sendAt,
    p_request_id: input.requestId,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw await deny(result.code, { ...denial, workspaceId: decision.workspaceId });
  return NextResponse.json(result.scheduled, { status: result.created ? 201 : 200 });
});
