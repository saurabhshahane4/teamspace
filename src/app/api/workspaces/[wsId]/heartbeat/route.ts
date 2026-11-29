import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { knownCode } from "@/lib/channels/actions";
import { parseWorkspaceId, requireMember } from "@/lib/settings/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.2 · POST /api/workspaces/:wsId/heartbeat → 200 { role } (AC-71, Q-S14-7, Q-S14-11).
// An open tab calls it every 30 seconds while visible. It records last_active_at (at most every
// five minutes) and, for a person whose access was turned off, answers 403 member_deactivated so
// the tab can show the notice. Handler order: requireUser → authorize (a live member) → rpc.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), role: z.string() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);
type Route = { params: Promise<{ wsId: string }> };

export const POST = mutation<Route>(async (_request, { supabase }, { params }) => {
  const user = await requireUser(supabase);
  const workspaceId = parseWorkspaceId((await params).wsId);
  const db = createServiceClient();
  await requireMember(db, user.id, workspaceId);

  const { data, error } = await db.rpc("touch_member", {
    p_actor: user.id,
    p_workspace: workspaceId,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return NextResponse.json({ role: result.role });
});
