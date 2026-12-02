import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeScheduled, type ScheduledAction } from "@/lib/authz/timers";
import { checkTimerTime, UpdateScheduledBody } from "@/lib/contracts/timers";
import { createServiceClient } from "@/lib/supabase/service";
import { deny, idFrom, Refused, ScheduledJson } from "@/lib/timers/server";

// docs/api.md §3.5c · PATCH /api/scheduled/:id { body?, sendAt? } → 200 ScheduledMessage (edit,
// reschedule) and DELETE /api/scheduled/:id → 204 (AC-93). requireUser → Zod → authorizeScheduled
// (the author only) → on deny writeAudit("scheduled.denied") + apiError → rpc.
type Route = { params: Promise<{ id: string }> };

const Updated = z.union([z.object({ ok: z.literal(true), scheduled: ScheduledJson }), Refused]);
const Deleted = z.union([z.object({ ok: z.literal(true) }), Refused]);

async function guard(
  action: ScheduledAction,
  id: string,
  userId: string,
  requestId: string,
  request: NextRequest,
) {
  const db = createServiceClient();
  const decision = await authorizeScheduled(db, userId, action, { id });
  const denial = {
    db,
    actorId: userId,
    workspaceId: decision.workspaceId,
    action: "scheduled.denied" as const,
    targetType: "scheduled_message" as const,
    targetId: id,
    channelId: decision.channelId,
    requestId,
    request,
    operation: action.slice("scheduled.".length),
  };
  if (!decision.allowed) throw await deny(decision.code, denial);
  return { db, denial };
}

export const PATCH = mutation<Route>(async (request, { requestId, supabase }, { params }) => {
  const user = await requireUser(supabase);
  const id = await idFrom(params, "scheduled_not_found");
  const input = await parseBody(request, UpdateScheduledBody);
  if (input.sendAt) {
    const problem = checkTimerTime(Date.parse(input.sendAt), Date.now());
    if (problem) throw new ApiFailure("validation_failed", { fields: { sendAt: problem } });
  }
  const { db, denial } = await guard("scheduled.edit", id, user.id, requestId, request);
  const { data, error } = await db.rpc("update_scheduled_message", {
    p_actor: user.id,
    p_id: id,
    p_body: (input.body ?? null) as string,
    p_send_at: (input.sendAt ?? null) as string,
  });
  if (error) throw error;
  const result = Updated.parse(data);
  if (!result.ok) throw await deny(result.code, denial);
  return NextResponse.json(result.scheduled);
});

export const DELETE = mutation<Route>(async (request, { requestId, supabase }, { params }) => {
  const user = await requireUser(supabase);
  const id = await idFrom(params, "scheduled_not_found");
  const { db, denial } = await guard("scheduled.delete", id, user.id, requestId, request);
  const { data, error } = await db.rpc("delete_scheduled_message", { p_actor: user.id, p_id: id });
  if (error) throw error;
  const result = Deleted.parse(data);
  if (!result.ok) throw await deny(result.code, denial);
  return new NextResponse(null, { status: 204 });
});
