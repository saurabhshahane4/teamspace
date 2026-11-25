import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { query, requireUser } from "@/lib/api/handler";
import { channelIdFrom, knownCode } from "@/lib/channels/actions";
import { readChannelView } from "@/lib/channels/view";

// docs/api.md §3.3 · GET /api/channels/:id → ChannelView (AC-07, AC-11, AC-37; ADR-0004 A12).
// channel_preview decides what the caller may see: a non-member of a private channel gets its
// name and lock only; a guest or outsider gets 404 channel_not_found.
export const GET = query<RouteContext<"/api/channels/[id]">>(
  async (_request, { supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);

    const result = await readChannelView(user.id, channelId);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json(result.channel);
  },
);
