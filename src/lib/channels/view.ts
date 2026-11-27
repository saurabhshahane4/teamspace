import "server-only";
import { z } from "zod";
import { ChannelView } from "@/lib/contracts/channels";
import { createServiceClient } from "@/lib/supabase/service";

// channel_preview (ADR-0004 A12) decides what the caller may see of a channel: a member gets
// the full view, a non-member of a private channel its name and lock only, and a guest or
// outsider nothing (`channel_not_found`, AC-37). Shared by GET /api/channels/:id and SCR-04.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), channel: ChannelView }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);
export type ChannelViewResult = z.infer<typeof RpcResult>;

export async function readChannelView(
  actorId: string,
  channelId: string,
): Promise<ChannelViewResult> {
  const { data, error } = await createServiceClient().rpc("channel_preview", {
    p_actor: actorId,
    p_channel: channelId,
  });
  if (error) throw error;
  return RpcResult.parse(data);
}
