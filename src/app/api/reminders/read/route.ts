import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { RemindersReadBody } from "@/lib/contracts/timers";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · POST /api/reminders/read { reminderIds } → 204 (AC-94): the Activity
// "Reminder" items that were opened. Only the caller's own fired reminders change; other ids are
// ignored, so nothing is learnt and nothing is audited (as POST /api/activity/read). Idempotent.
const RpcResult = z.object({ ok: z.literal(true), changed: z.number().int() });

export const POST = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, RemindersReadBody);
  const decision = decideOwnState("activity.read", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  const db = createServiceClient();
  const { data, error } = await db.rpc("mark_reminders_read", {
    p_actor: user.id,
    p_ids: input.reminderIds,
  });
  if (error) throw error;
  RpcResult.parse(data);
  return new NextResponse(null, { status: 204 });
});
