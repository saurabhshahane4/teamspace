// Slice 18 · the browser's writes (docs/api.md §3.5d). Every one goes through an /api route
// (security rule 1); each resolves to whether it worked, and never throws.

async function call(url: string, method: string, body?: unknown): Promise<Response | null> {
  try {
    return await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return null;
  }
}

/** AC-90: follow (PUT) or unfollow (DELETE) a thread. */
export async function setThreadFollow(threadId: string, following: boolean): Promise<boolean> {
  const response = await call(`/api/messages/${threadId}/follow`, following ? "PUT" : "DELETE");
  return response?.ok ?? false;
}

/** AC-88: the read position moves to just before the message; null when refused. */
export async function markMessageUnread(
  messageId: string,
): Promise<{ channelId: string; lastReadSeq: number } | null> {
  const response = await call(`/api/messages/${messageId}/unread`, "POST");
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as {
    channelId: string;
    lastReadSeq: number;
  } | null;
}

/** AC-87: opening or replying to a followed thread marks it read. */
export async function markThreadRead(threadId: string): Promise<boolean> {
  const response = await call(`/api/threads/${threadId}/read`, "POST");
  return response?.ok ?? false;
}

/** AC-86: "Mark as read" (one) or "Mark all as read" (every conversation shown). */
export async function markConversationsRead(
  workspaceId: string,
  conversations: { channelId: string; seq: number }[],
): Promise<boolean> {
  if (conversations.length === 0) return true;
  const response = await call(`/api/workspaces/${workspaceId}/unreads/read`, "POST", {
    conversations,
  });
  return response?.ok ?? false;
}
