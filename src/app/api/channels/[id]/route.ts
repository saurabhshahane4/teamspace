import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, query, requireUser } from "@/lib/api/handler";
import { authorizeChannelWrite, channelIdFrom, knownCode } from "@/lib/channels/actions";
import { readChannelView } from "@/lib/channels/view";
import { ChannelView, UpdateChannelBody } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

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

// docs/api.md §3.3 · PATCH /api/channels/:id { topic } → 200 (AC-11, AC-64). A channel member who
// isn't a guest sets or clears the topic; a change also posts a system line in the channel, inside
// `update_channel_topic`'s transaction (docs/plans/slice-13.md Q-S13-16). Slice 3 left denials
// unaudited; rule 1 asks for it, so a refusal is audited as `channel.topic_denied` (Q-S13-18).
const TopicResult = z.union([
  z.object({ ok: z.literal(true), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const PATCH = mutation<RouteContext<"/api/channels/[id]">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = await channelIdFrom(params);
    const input = await parseBody(request, UpdateChannelBody);

    const db = createServiceClient();
    await authorizeChannelWrite(db, {
      user,
      action: "channel.update_topic",
      channelId,
      auditAction: "channel.topic_denied",
      requestId,
      request,
    });

    const { data, error } = await db.rpc("update_channel_topic", {
      p_actor: user.id,
      p_channel: channelId,
      p_topic: input.topic,
    });
    if (error) throw error;
    const result = TopicResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json(result.channel);
  },
);
