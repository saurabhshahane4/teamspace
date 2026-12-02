import { NextResponse } from "next/server";
import { mutation, requireUser } from "@/lib/api/handler";
import { authorizeSidebarConversation } from "@/lib/authz/sidebar";
import { denyUnlessAllowed, expectChanged, idFrom } from "@/lib/sidebar/routes";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · PUT stars and DELETE unstars a channel or conversation for the caller
// (AC-84). Both answer 204 and are idempotent. requireUser → Zod (the id) → authorize → on deny
// writeAudit("sidebar.denied") + apiError → rpc('set_sidebar_star'), which tells the caller's
// other tabs with `sidebar.changed`.
function starRoute(starred: boolean) {
  return mutation<RouteContext<"/api/channels/[id]/star">>(
    async (request, { requestId, supabase }, { params }) => {
      const user = await requireUser(supabase);
      const channelId = await idFrom(params, "id", "channel_not_found");

      const db = createServiceClient();
      const decision = await authorizeSidebarConversation(db, user.id, { channelId });
      await denyUnlessAllowed(db, decision, {
        user,
        requestId,
        request,
        targetType: "channel",
        targetId: channelId,
        channelId,
        operation: starred ? "star" : "unstar",
      });

      const { data, error } = await db.rpc("set_sidebar_star", {
        p_actor: user.id,
        p_channel: channelId,
        p_starred: starred,
      });
      if (error) throw error;
      expectChanged(data);
      return new NextResponse(null, { status: 204 });
    },
  );
}

export const PUT = starRoute(true);
export const DELETE = starRoute(false);
