import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { UpdateProfileBody } from "@/lib/contracts/profile";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · PATCH /api/me/profile { displayName?, title?, timeZone? } → 200 { displayName, title, timeZone } (AC-59, AC-66).
// Handler order is security rule 1: requireUser → Zod → authorize (always allowed) → rpc. The
// profile is the caller's own, so there is no denial to audit.
const RpcResult = z.union([
  z.object({
    ok: z.literal(true),
    displayName: z.string(),
    title: z.string().nullable(),
    timeZone: z.string().nullable(),
  }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const PATCH = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, UpdateProfileBody);
  const decision = decideOwnState("profile.update", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("update_profile", {
    p_actor: user.id,
    p_patch: input,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return NextResponse.json({
    displayName: result.displayName,
    title: result.title,
    timeZone: result.timeZone,
  });
});
