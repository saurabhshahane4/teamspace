import { NextResponse } from "next/server";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeWorkspaceMember } from "@/lib/authz/workspace-admin";
import { CreateSectionBody } from "@/lib/contracts/sidebar";
import { denyUnlessAllowed, expectSection, idFrom } from "@/lib/sidebar/routes";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · POST /api/workspaces/:wsId/sidebar-sections { name } → 201 Section (AC-85).
// Every role has personal sections (PRD §2.2). create_sidebar_section checks the name, the
// case-insensitive uniqueness (409 section_name_taken) and the cap of 20 (409 limit_reached).
export const POST = mutation<RouteContext<"/api/workspaces/[wsId]/sidebar-sections">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const workspaceId = await idFrom(params, "wsId", "workspace_not_found");
    const { name } = await parseBody(request, CreateSectionBody);

    const db = createServiceClient();
    await denyUnlessAllowed(db, await authorizeWorkspaceMember(db, user.id, { workspaceId }), {
      user,
      requestId,
      request,
      targetType: "workspace",
      targetId: workspaceId,
      operation: "create_section",
    });

    const { data, error } = await db.rpc("create_sidebar_section", {
      p_actor: user.id,
      p_workspace: workspaceId,
      p_name: name,
    });
    if (error) throw error;
    return NextResponse.json(expectSection(data), { status: 201 });
  },
);
