import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { checkDndUntil, DndBody } from "@/lib/contracts/activity";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · PUT /api/me/dnd { until } → 200 { until } and DELETE → 204 (AC-54). Handler
// order is security rule 1: requireUser → Zod → authorize (always allowed) → rpc. Do not disturb
// belongs to the caller alone, so there is no denial to audit; a bad end time is a validation error. The
// browser works out "30 minutes", "1 hour" and "tomorrow" in its own time zone (Q-S11-13).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), until: z.string().nullable().optional() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const PUT = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, DndBody);
  const decision = decideOwnState("dnd.set", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  const problem = checkDndUntil(input.until, Date.now());
  if (problem) throw new ApiFailure("validation_failed", { fields: { until: problem } });

  const db = createServiceClient();
  // null is "until turned off"; the generated type for a function argument has no null.
  const { data, error } = await db.rpc("set_dnd", {
    p_actor: user.id,
    p_until: input.until as unknown as string,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code), { fields: { until: result.code } });
  return NextResponse.json({ until: input.until });
});

export const DELETE = mutation(async (_request, { supabase }) => {
  const user = await requireUser(supabase);
  const decision = decideOwnState("dnd.clear", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  const db = createServiceClient();
  const { error } = await db.rpc("clear_dnd", { p_actor: user.id });
  if (error) throw error;
  return new NextResponse(null, { status: 204 });
});
