import { NextResponse } from "next/server";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeSection } from "@/lib/authz/sidebar";
import { RenameSectionBody } from "@/lib/contracts/sidebar";
import { denyUnlessAllowed, expectChanged, expectSection, idFrom } from "@/lib/sidebar/routes";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · PATCH /api/sidebar-sections/:id { name } → 200 Section, and DELETE → 204
// (AC-85). Only the owner's own section; anyone else's is 404 section_not_found. Deleting a section
// puts its conversations back in Channels or Direct messages (the placements cascade).

export const PATCH = mutation<RouteContext<"/api/sidebar-sections/[id]">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const sectionId = await idFrom(params, "id", "section_not_found");
    const { name } = await parseBody(request, RenameSectionBody);

    const db = createServiceClient();
    await denyUnlessAllowed(db, await authorizeSection(db, user.id, { sectionId }), {
      user,
      requestId,
      request,
      targetType: "sidebar_section",
      targetId: sectionId,
      operation: "rename_section",
    });

    const { data, error } = await db.rpc("rename_sidebar_section", {
      p_actor: user.id,
      p_section: sectionId,
      p_name: name,
    });
    if (error) throw error;
    return NextResponse.json(expectSection(data));
  },
);

export const DELETE = mutation<RouteContext<"/api/sidebar-sections/[id]">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const sectionId = await idFrom(params, "id", "section_not_found");

    const db = createServiceClient();
    await denyUnlessAllowed(db, await authorizeSection(db, user.id, { sectionId }), {
      user,
      requestId,
      request,
      targetType: "sidebar_section",
      targetId: sectionId,
      operation: "delete_section",
    });

    const { data, error } = await db.rpc("delete_sidebar_section", {
      p_actor: user.id,
      p_section: sectionId,
    });
    if (error) throw error;
    expectChanged(data);
    return new NextResponse(null, { status: 204 });
  },
);
