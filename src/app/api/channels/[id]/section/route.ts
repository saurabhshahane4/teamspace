import { NextResponse } from "next/server";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeSection, authorizeSidebarConversation } from "@/lib/authz/sidebar";
import { MoveBody } from "@/lib/contracts/sidebar";
import { denyUnlessAllowed, expectChanged, idFrom } from "@/lib/sidebar/routes";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · PUT /api/channels/:id/section { sectionId | null } → 204 (AC-85 "Move to…").
// The conversation must be the caller's (as for a star) and the section one of their own in the
// same workspace; null puts it back in Channels or Direct messages. Idempotent.
export const PUT = mutation<RouteContext<"/api/channels/[id]/section">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await idFrom(params, "id", "channel_not_found");
    const { sectionId } = await parseBody(request, MoveBody);

    const db = createServiceClient();
    const audit = {
      user,
      requestId,
      request,
      targetType: "channel" as const,
      targetId: channelId,
      channelId,
      operation: "move",
    };
    const workspaceId = await denyUnlessAllowed(
      db,
      await authorizeSidebarConversation(db, user.id, { channelId }),
      audit,
    );
    if (sectionId) {
      const section = await authorizeSection(db, user.id, { sectionId });
      // A section of another workspace can't hold this conversation; it looks like an unknown one.
      await denyUnlessAllowed(
        db,
        section.allowed && section.workspaceId !== workspaceId
          ? { allowed: false, code: "section_not_found", workspaceId }
          : section,
        audit,
      );
    }

    const { data, error } = await db.rpc("move_to_sidebar_section", {
      p_actor: user.id,
      p_channel: channelId,
      p_section: sectionId as string,
    });
    if (error) throw error;
    expectChanged(data);
    return new NextResponse(null, { status: 204 });
  },
);
