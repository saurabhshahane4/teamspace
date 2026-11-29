import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { query, requireUser } from "@/lib/api/handler";
import { AVATAR_BUCKET, AVATAR_CACHE_SECONDS, AVATAR_LINK_SECONDS } from "@/lib/files/avatar";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · GET /api/avatars/:userId → 302 to a signed link of five minutes (AC-66,
// Q-S14-2). Who may see an avatar is who may see the profile (AC-09): the row is read as the
// caller, under RLS, so a guest who shares no channel with the person gets the same 404 as a
// person without a picture. The page links to this route, never to a signed URL, so following it
// again renews an expired link.
export const GET = query<RouteContext<"/api/avatars/[userId]">>(
  async (_request, { supabase }, { params }) => {
    await requireUser(supabase);
    const id = z.uuid().safeParse((await params).userId);
    if (!id.success) throw new ApiFailure("attachment_not_found");

    const { data: row, error } = await supabase
      .from("profile")
      .select("avatar_path")
      .eq("id", id.data)
      .maybeSingle();
    if (error) throw error;
    if (!row?.avatar_path) throw new ApiFailure("attachment_not_found");

    const db = createServiceClient();
    const signed = await db.storage
      .from(AVATAR_BUCKET)
      .createSignedUrl(row.avatar_path, AVATAR_LINK_SECONDS);
    if (signed.error || !signed.data) throw new ApiFailure("attachment_not_found");

    const response = NextResponse.redirect(signed.data.signedUrl, 302);
    response.headers.set("cache-control", `private, max-age=${AVATAR_CACHE_SECONDS}`);
    return response;
  },
);
