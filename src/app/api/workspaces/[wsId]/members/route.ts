import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { query, requireUser } from "@/lib/api/handler";
import { MembersQuery, type MemberRow } from "@/lib/contracts/settings";
import { parseWorkspaceId, requireAdmin } from "@/lib/settings/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.2 · GET /api/workspaces/:wsId/members?q= → 200 { members } (AC-71). Admins only:
// the list carries email addresses, which no RLS policy exposes. Handler order: requireUser → Zod →
// authorize → on deny writeAudit + apiError → rpc('list_members').
type Route = { params: Promise<{ wsId: string }> };

export const GET = query<Route>(async (request, { requestId, supabase }, { params }) => {
  const user = await requireUser(supabase);
  const workspaceId = parseWorkspaceId((await params).wsId);
  const parsed = MembersQuery.safeParse(
    Object.fromEntries(new URL(request.url).searchParams.entries()),
  );
  if (!parsed.success)
    throw new ApiFailure("validation_failed", { fields: { q: "Search for up to 80 characters." } });

  const db = createServiceClient();
  await requireAdmin(
    {
      db,
      userId: user.id,
      requestId,
      request,
      workspaceId,
      audit: "member.denied",
      targetType: "member",
      metadata: { operation: "list" },
    },
    "members.list",
  );

  const { data, error } = await db.rpc("list_members", {
    p_actor: user.id,
    p_workspace: workspaceId,
    p_q: parsed.data.q ?? "",
  });
  if (error) throw error;
  const members: MemberRow[] = (data ?? []).map((row) => ({
    userId: row.user_id,
    displayName: row.display_name,
    email: row.email,
    role: row.role,
    status: row.status === "deactivated" ? "deactivated" : "active",
    lastActiveAt: row.last_active_at,
  }));
  return NextResponse.json({ members });
});
