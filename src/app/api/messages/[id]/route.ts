import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeMessage, type MessageAction } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { EditMessageBody } from "@/lib/contracts/messages";
import { sweepAbandoned } from "@/lib/files/server";
import { messageById } from "@/lib/messages/read";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5 · PATCH and DELETE /api/messages/:id (AC-18, AC-41). Handler order is
// security rule 1. Denials are not audited: ADR-0005 lists no event for edits or deletes
// (docs/plans/slice-2.md Q-S2-1).
type Route = RouteContext<"/api/messages/[id]">;

const EditResult = z.union([
  z.object({ ok: z.literal(true), message: z.object({ id: z.uuid() }) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);
const DeleteResult = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

/** The `:id` of a message route; an id that isn't a uuid can't name a message. */
async function messageIdFrom(params: Route["params"]): Promise<string> {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) throw new ApiFailure("message_not_found");
  return id.data;
}

async function authorized(actorId: string, action: MessageAction, messageId: string) {
  const db = createServiceClient();
  const decision = await authorizeMessage(db, actorId, action, { messageId });
  if (!decision.allowed) throw new ApiFailure(decision.code);
  return { db, workspaceId: decision.workspaceId };
}

export const PATCH = mutation<Route>(async (request, { supabase }, { params }) => {
  const user = await requireUser(supabase);
  const messageId = await messageIdFrom(params);
  const input = await parseBody(request, EditMessageBody);
  const { db, workspaceId } = await authorized(user.id, "message.edit", messageId);

  const { data, error } = await db.rpc("edit_message", {
    p_actor: user.id,
    p_message: messageId,
    p_body: input.body,
  });
  if (error) throw error;
  const result = EditResult.parse(data);
  if (!result.ok) {
    // An emptied text without files (Q-S12-5) is the same 400 with its field as before Slice 12.
    if (result.code === "validation_failed")
      throw new ApiFailure("validation_failed", { fields: { body: "Write a message first." } });
    throw new ApiFailure(knownCode(result.code));
  }

  // Read back as the caller, under RLS, joined to the author's profile and role.
  const message = await messageById(supabase, workspaceId, messageId, user.id);
  if (!message) throw new Error(`message ${messageId} not readable by its author`);
  return NextResponse.json(message, { status: 200 });
});

export const DELETE = mutation<Route>(async (_request, { supabase }, { params }) => {
  const user = await requireUser(supabase);
  const messageId = await messageIdFrom(params);
  const { db } = await authorized(user.id, "message.delete", messageId);

  const { data, error } = await db.rpc("delete_message", {
    p_actor: user.id,
    p_message: messageId,
  });
  if (error) throw error;
  const result = DeleteResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  // AC-57: the rows went with the message; remove their objects from Storage now. A failure
  // leaves them queued for the next sweep (Q-S12-13).
  await sweepAbandoned(db).catch((failure) =>
    console.error(JSON.stringify({ messageId, sweep: String(failure) })),
  );
  return new NextResponse(null, { status: 204 });
});
