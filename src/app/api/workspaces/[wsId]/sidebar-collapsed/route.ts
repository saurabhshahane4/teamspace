import { NextResponse } from "next/server";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeSection } from "@/lib/authz/sidebar";
import { authorizeWorkspaceMember } from "@/lib/authz/workspace-admin";
import { BUILT_IN_SECTIONS, CollapseBody } from "@/lib/contracts/sidebar";
import { denyUnlessAllowed, expectChanged, idFrom } from "@/lib/sidebar/routes";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · PUT /api/workspaces/:wsId/sidebar-collapsed { section, collapsed } → 204
// (AC-83). `section` is starred, channels, dms, or the id of one of the caller's sections in this
// workspace. The state is stored, so it follows the person to other tabs and devices
// (`sidebar.changed`). Idempotent.
export const PUT = mutation<RouteContext<"/api/workspaces/[wsId]/sidebar-collapsed">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const workspaceId = await idFrom(params, "wsId", "workspace_not_found");
    const { section, collapsed } = await parseBody(request, CollapseBody);

    const db = createServiceClient();
    const audit = {
      user,
      requestId,
      request,
      targetType: "workspace" as const,
      targetId: workspaceId,
      operation: "collapse",
    };
    await denyUnlessAllowed(
      db,
      await authorizeWorkspaceMember(db, user.id, { workspaceId }),
      audit,
    );
    if (!(BUILT_IN_SECTIONS as readonly string[]).includes(section)) {
      const decision = await authorizeSection(db, user.id, { sectionId: section });
      await denyUnlessAllowed(
        db,
        decision.allowed && decision.workspaceId !== workspaceId
          ? { allowed: false, code: "section_not_found", workspaceId }
          : decision,
        { ...audit, targetType: "sidebar_section", targetId: section },
      );
    }

    const { data, error } = await db.rpc("set_sidebar_collapsed", {
      p_actor: user.id,
      p_workspace: workspaceId,
      p_section: section,
      p_collapsed: collapsed,
    });
    if (error) throw error;
    expectChanged(data);
    return new NextResponse(null, { status: 204 });
  },
);
