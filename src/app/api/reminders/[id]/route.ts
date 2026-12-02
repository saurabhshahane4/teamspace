import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { createServiceClient } from "@/lib/supabase/service";
import { idFrom } from "@/lib/timers/server";

// docs/api.md §3.5e · DELETE /api/reminders/:id → 204 (AC-94). Idempotent, and nothing to audit:
// cancel_reminder deletes only the caller's own row, so the answer is the same whether or not the
// id exists or is someone else's (as un-saving, Q-S13-13). A person can always cancel a reminder,
// even on a message they can no longer read.
type Route = { params: Promise<{ id: string }> };

const RpcResult = z.object({ ok: z.literal(true), changed: z.boolean() });

export const DELETE = mutation<Route>(async (_request, { supabase }, { params }) => {
  const user = await requireUser(supabase);
  const id = await idFrom(params, "validation_failed");
  const decision = decideOwnState("activity.read", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  const db = createServiceClient();
  const { data, error } = await db.rpc("cancel_reminder", { p_actor: user.id, p_id: id });
  if (error) throw error;
  RpcResult.parse(data);
  return new NextResponse(null, { status: 204 });
});
