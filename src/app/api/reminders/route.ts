import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeReminder } from "@/lib/authz/timers";
import { checkTimerTime, SetReminderBody } from "@/lib/contracts/timers";
import { createServiceClient } from "@/lib/supabase/service";
import { deny, Refused, ReminderJson } from "@/lib/timers/server";

// docs/api.md §3.5e · POST /api/reminders { messageId, remindAt } → 201 Reminder (200 when a
// waiting reminder on that message was moved). AC-94. requireUser → Zod → authorizeReminder (can
// read the message) → on deny writeAudit("reminder.denied") + apiError → rpc("set_reminder").
const RpcResult = z.union([
  z.object({ ok: z.literal(true), created: z.boolean(), reminder: ReminderJson }),
  Refused,
]);

export const POST = mutation(async (request, { requestId, supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, SetReminderBody);
  const problem = checkTimerTime(Date.parse(input.remindAt), Date.now());
  if (problem) throw new ApiFailure("validation_failed", { fields: { remindAt: problem } });

  const db = createServiceClient();
  const decision = await authorizeReminder(db, user.id, { messageId: input.messageId });
  const denial = {
    db,
    actorId: user.id,
    workspaceId: decision.workspaceId,
    action: "reminder.denied" as const,
    targetType: "message" as const,
    targetId: input.messageId,
    channelId: decision.channelId,
    requestId,
    request,
    operation: "set",
  };
  if (!decision.allowed) throw await deny(decision.code, denial);

  const { data, error } = await db.rpc("set_reminder", {
    p_actor: user.id,
    p_message: input.messageId,
    p_remind_at: input.remindAt,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw await deny(result.code, denial);
  return NextResponse.json(result.reminder, { status: result.created ? 201 : 200 });
});
