import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChannelKind, JoinRequestStatus } from "@/lib/contracts/channels";
import { MAX_DM_PEOPLE } from "@/lib/contracts/direct-messages";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

// ADR-0004 layer 2: every write asks authorize() first. The write SQL functions check again
// inside their transaction. Actions follow the PRD §2.2 matrix.

export type Action =
  | "channel.post"
  | "channel.read" // GET /api/channels/:id (preview): AC-07, AC-37
  | "channel.join" // AC-06, AC-14 (6)
  | "channel.add_member" // AC-08, AC-14 (5)
  | "channel.leave" // AC-10, AC-15
  | "channel.update_topic" // AC-11
  | "channel.mark_read" // POST /api/channels/:id/read: AC-27 (mirrors mark_read)
  | "channel.mute" // PUT and DELETE /api/channels/:id/mute: AC-53 (mirrors set_channel_mute)
  | "channel.request_join"; // POST /api/channels/:id/join-requests: AC-32 (mirrors request_join)

export type Decision =
  | { allowed: true; workspaceId: string }
  | { allowed: false; code: ErrorCode; workspaceId: string | null };

export interface ChannelFacts {
  /** null when the channel doesn't exist or is deleted. `kind` is a channel when absent. */
  channel: { workspaceId: string; visibility: "public" | "private"; kind?: ChannelKind } | null;
  isChannelMember: boolean;
  /** The actor's role in the channel's workspace; null when not a member of it. */
  role: WorkspaceRole | null;
}

/** The decision for an action, from facts already loaded. Pure, so it's unit tested. */
export function decide(action: Action, facts: ChannelFacts): Decision {
  if (!facts.channel) return { allowed: false, code: "channel_not_found", workspaceId: null };
  const { workspaceId, visibility, kind = "channel" } = facts.channel;
  const allow: Decision = { allowed: true, workspaceId };
  const deny = (code: ErrorCode): Decision => ({ allowed: false, code, workspaceId });

  // ADR-0017, AC-45: a direct message exists only for its participants, whatever their role.
  // Admins get no override; there is no join, no member management, no topic and no requests.
  if (kind !== "channel") {
    if (facts.role === null || !facts.isChannelMember) return deny("channel_not_found");
    switch (action) {
      case "channel.post":
      case "channel.read":
      case "channel.mark_read":
      case "channel.mute":
        return allow;
      case "channel.join":
      case "channel.request_join":
        return deny("already_member");
      case "channel.add_member":
      case "channel.update_topic":
        return deny("forbidden_role");
      case "channel.leave":
        // A group may be left; a one-to-one belongs to the pair (Q-S9-6).
        return kind === "group_dm" ? allow : deny("forbidden_role");
    }
  }

  // Guests and outsiders may not learn a channel exists unless they're in it (ADR-0004 A12, AC-37).
  if (facts.role === null || (facts.role === "guest" && !facts.isChannelMember))
    return deny("channel_not_found");

  switch (action) {
    case "channel.post":
      return facts.isChannelMember ? allow : deny("not_a_member");
    case "channel.read":
      // Members see the channel; others see a preview (name and lock for private channels).
      return allow;
    case "channel.join":
      if (facts.isChannelMember) return deny("already_member");
      // Private channels: admins only, and the join is logged (AC-14 (6), Q2).
      if (visibility === "private" && facts.role !== "admin") return deny("forbidden_role");
      return allow;
    case "channel.add_member":
      if (facts.role === "guest") return deny("forbidden_role"); // PRD §2.2: guests can't add
      if (facts.role === "admin") return allow;
      if (!facts.isChannelMember) return deny("not_a_member");
      // Data model §5 names channel members for private channels only; public is refused until
      // the spec says otherwise (docs/plans/progress.md, Slice 1 PR 2 note).
      return visibility === "private" ? allow : deny("forbidden_role");
    case "channel.leave":
    case "channel.mark_read":
      return facts.isChannelMember ? allow : deny("not_a_member");
    case "channel.mute":
      // Any role, a guest too, but only for a channel they are in (AC-53). Someone who can't read a
      // private channel gets the answer for an unknown id (AC-37), as set_channel_mute does.
      if (facts.isChannelMember) return allow;
      return visibility === "private" ? deny("channel_not_found") : deny("not_a_member");
    case "channel.update_topic":
      if (!facts.isChannelMember) return deny("not_a_member");
      // SCR-06: a guest's settings are read-only (docs/plans/slice-3.md Q-S3-2).
      return facts.role === "guest" ? deny("forbidden_role") : allow;
    case "channel.request_join":
      if (facts.isChannelMember) return deny("already_member");
      // Anyone who may ask to join a public channel may simply join it (slice-7.md Q-S7-12).
      return visibility === "private" ? allow : deny("forbidden_role");
  }
}

/** Deciding a join request (AC-33): PRD §2.2 "Approve or decline a join request". */
export type JoinRequestAction = "join_request.approve" | "join_request.decline";

export interface JoinRequestFacts {
  /** null when the request doesn't exist or its channel is deleted. */
  request: {
    workspaceId: string;
    status: JoinRequestStatus;
    /** Pending past expires_at (AC-34). */
    expired: boolean;
  } | null;
  /** The actor is a member of the request's channel. */
  isChannelMember: boolean;
  /** The actor's role in the request's workspace; null when not a member of it. */
  role: WorkspaceRole | null;
}

/**
 * The decision for approving or declining a join request, in `decide_join_request`'s order:
 * outsiders and guests outside the channel may not learn the request exists; then channel
 * members only, not guests (Q-S7-14); then it must still be pending and not expired (AC-34).
 */
export function decideJoinRequest(
  // Both actions have the same rule; the parameter keeps call sites explicit.
  _action: JoinRequestAction,
  facts: JoinRequestFacts,
): Decision {
  const { request, role, isChannelMember } = facts;
  if (!request || role === null)
    return { allowed: false, code: "join_request_not_found", workspaceId: null };
  const { workspaceId } = request;
  const deny = (code: ErrorCode): Decision => ({ allowed: false, code, workspaceId });
  if (role === "guest" && !isChannelMember) return deny("join_request_not_found");
  if (!isChannelMember) return deny("not_a_member");
  if (role === "guest") return deny("forbidden_role");
  if (request.status === "expired" || (request.status === "pending" && request.expired))
    return deny("join_request_expired");
  if (request.status !== "pending") return deny("join_request_not_found"); // already decided
  return { allowed: true, workspaceId };
}

/** Reaction actions (AC-46): anyone who can post where the message is (slice-8.md Q-S8-2). */
export type ReactionAction = "reaction.add" | "reaction.remove";

export interface ReactionFacts {
  /** null when the message doesn't exist. */
  message: { deleted: boolean } | null;
  /** The message's channel's workspace; null when there's no message or channel. */
  workspaceId: string | null;
  /** The actor's role in that workspace; null when not a member of it. */
  role: WorkspaceRole | null;
  canReadChannel: boolean;
  isChannelMember: boolean;
}

/**
 * The decision for adding or removing a reaction, in `add_reaction`'s order: a caller who can't
 * read the channel may not learn the message exists (AC-37), a deleted message is gone (Q-S8-7),
 * then channel members only (a member or admin reading a public channel gets `not_a_member`). A
 * denial names the workspace only for its own members, so the audit row has somewhere to go.
 */
export function decideReaction(_action: ReactionAction, facts: ReactionFacts): Decision {
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId: facts.role ? facts.workspaceId : null,
  });
  if (!facts.message || !facts.canReadChannel || !facts.workspaceId)
    return deny("message_not_found");
  if (facts.message.deleted) return deny("message_not_found");
  if (!facts.isChannelMember) return deny("not_a_member");
  return { allowed: true, workspaceId: facts.workspaceId };
}

/**
 * Pins and saved messages (AC-60, AC-61; docs/plans/slice-13.md Q-S13-10, Q-S13-13). Pinning is for
 * anyone who can post where the message is; saving, for anyone who can read it.
 */
export type MarkAction = "pin.add" | "pin.remove" | "saved.add";

export interface MarkFacts {
  /** null when the message doesn't exist. */
  message: { deleted: boolean; topLevel: boolean; system: boolean } | null;
  /** The message's channel's workspace; null when there's no message or channel. */
  workspaceId: string | null;
  /** The actor's role in that workspace; null when not a member of it. */
  role: WorkspaceRole | null;
  canReadChannel: boolean;
  isChannelMember: boolean;
}

/**
 * The decision for a pin or a save, in `pin_message` / `save_message`'s order: a caller who can't
 * read the channel may not learn the message exists (AC-37), a deleted message or a system line is
 * no target (Q-S13-15), then pins need a channel member (a member or admin reading a public channel
 * gets `not_a_member`) and a top-level message. A denial names the workspace only for its own
 * members, so the audit row has somewhere to go.
 */
export function decideMark(action: MarkAction, facts: MarkFacts): Decision {
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId: facts.role ? facts.workspaceId : null,
  });
  if (!facts.message || !facts.canReadChannel || !facts.workspaceId)
    return deny("message_not_found");
  if (facts.message.deleted || facts.message.system) return deny("message_not_found");
  if (action !== "saved.add") {
    if (!facts.isChannelMember) return deny("not_a_member");
    if (action === "pin.add" && !facts.message.topLevel) return deny("validation_failed");
  }
  return { allowed: true, workspaceId: facts.workspaceId };
}

/**
 * AC-05 · PRD §2.2 "Create a channel": members and admins of the workspace; guests can't (Q1).
 * An outsider gets no workspace id, so nothing is audited against a workspace they aren't in.
 */
export function decideCreateChannel(workspaceId: string, role: WorkspaceRole | null): Decision {
  if (role === "member" || role === "admin") return { allowed: true, workspaceId };
  return { allowed: false, code: "forbidden_role", workspaceId: role ? workspaceId : null };
}

/**
 * The actor may read the channel's messages: a channel member, or a member or admin of the
 * workspace when the channel is public. Same rule as `private.actor_can_read_channel`.
 */
export function canReadChannel(facts: ChannelFacts): boolean {
  if (!facts.channel) return false;
  if (facts.isChannelMember) return true;
  // A direct message has no public branch (AC-45).
  if ((facts.channel.kind ?? "channel") !== "channel") return false;
  return (
    facts.channel.visibility === "public" && (facts.role === "member" || facts.role === "admin")
  );
}

/** Message actions (AC-18): the author's only. */
export type MessageAction = "message.edit" | "message.delete";

export interface MessageFacts {
  /** null when the message doesn't exist. */
  /** `system` is a line the server posted (AC-64): nobody edits or deletes one. */
  message: { authorId: string; deleted: boolean; system?: boolean } | null;
  canReadChannel: boolean;
  /** The message's channel's workspace; null when there's no message or channel. */
  workspaceId: string | null;
}

/**
 * The decision for editing or deleting a message. Checks run in `edit_message` /
 * `delete_message`'s order: a caller who can't read the channel may not learn the message exists
 * (AC-37), then author only, then a deleted message is gone.
 */
export function decideMessage(
  // Both actions have the same rule today; the parameter keeps call sites explicit.
  _action: MessageAction,
  actorId: string,
  facts: MessageFacts,
): Decision {
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId: facts.workspaceId,
  });
  if (!facts.message || !facts.canReadChannel || !facts.workspaceId)
    return deny("message_not_found");
  if (facts.message.system) return deny("forbidden_role"); // AC-64, even for the person it names
  if (facts.message.authorId !== actorId) return deny("forbidden_role");
  if (facts.message.deleted) return deny("message_not_found");
  return { allowed: true, workspaceId: facts.workspaceId };
}

type Db = SupabaseClient<Database>;

/** The channel facts for an actor, read with the service client (it sees every channel). */
export async function loadChannelFacts(
  db: Db,
  actorId: string,
  channelId: string,
): Promise<ChannelFacts> {
  const { data: channel, error } = await db
    .from("channel")
    .select("workspace_id, visibility, kind")
    .eq("id", channelId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!channel) return { channel: null, isChannelMember: false, role: null };

  const [member, workspaceMember] = await Promise.all([
    db
      .from("channel_member")
      .select("user_id")
      .eq("channel_id", channelId)
      .eq("user_id", actorId)
      .maybeSingle(),
    db
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", channel.workspace_id)
      .eq("user_id", actorId)
      .maybeSingle(),
  ]);
  if (member.error) throw member.error;
  if (workspaceMember.error) throw workspaceMember.error;

  return {
    channel: {
      workspaceId: channel.workspace_id,
      visibility: channel.visibility,
      kind: channel.kind,
    },
    isChannelMember: Boolean(member.data),
    role: workspaceMember.data?.role ?? null,
  };
}

/**
 * Loads the facts with the service client (it must see channels the actor can't) and decides.
 */
export async function authorize(
  db: Db,
  actorId: string,
  action: Action,
  resource: { channelId: string },
): Promise<Decision> {
  return decide(action, await loadChannelFacts(db, actorId, resource.channelId));
}

/** `authorize()` for a message action: loads the message and its channel's facts, then decides. */
export async function authorizeMessage(
  db: Db,
  actorId: string,
  action: MessageAction,
  resource: { messageId: string },
): Promise<Decision> {
  const { data: message, error } = await db
    .from("message")
    .select("channel_id, author_id, deleted_at, kind")
    .eq("id", resource.messageId)
    .maybeSingle();
  if (error) throw error;
  if (!message)
    return decideMessage(action, actorId, {
      message: null,
      canReadChannel: false,
      workspaceId: null,
    });

  const facts = await loadChannelFacts(db, actorId, message.channel_id);
  return decideMessage(action, actorId, {
    message: {
      authorId: message.author_id,
      deleted: message.deleted_at !== null,
      system: message.kind !== "user",
    },
    canReadChannel: canReadChannel(facts),
    workspaceId: facts.channel?.workspaceId ?? null,
  });
}

/** `authorize()` for a reaction: loads the message and its channel's facts, then decides. */
export async function authorizeReaction(
  db: Db,
  actorId: string,
  action: ReactionAction,
  resource: { messageId: string },
): Promise<Decision & { channelId: string | null }> {
  const { data: message, error } = await db
    .from("message")
    .select("channel_id, deleted_at")
    .eq("id", resource.messageId)
    .maybeSingle();
  if (error) throw error;
  if (!message)
    return {
      ...decideReaction(action, {
        message: null,
        workspaceId: null,
        role: null,
        canReadChannel: false,
        isChannelMember: false,
      }),
      channelId: null,
    };

  const facts = await loadChannelFacts(db, actorId, message.channel_id);
  return {
    ...decideReaction(action, {
      message: { deleted: message.deleted_at !== null },
      workspaceId: facts.channel?.workspaceId ?? null,
      role: facts.role,
      canReadChannel: canReadChannel(facts),
      isChannelMember: facts.isChannelMember,
    }),
    channelId: message.channel_id,
  };
}

/** `authorize()` for a pin or a save: loads the message and its channel's facts, then decides. */
export async function authorizeMark(
  db: Db,
  actorId: string,
  action: MarkAction,
  resource: { messageId: string },
): Promise<Decision & { channelId: string | null }> {
  const { data: message, error } = await db
    .from("message")
    .select("channel_id, deleted_at, parent_id, kind")
    .eq("id", resource.messageId)
    .maybeSingle();
  if (error) throw error;
  if (!message)
    return {
      ...decideMark(action, {
        message: null,
        workspaceId: null,
        role: null,
        canReadChannel: false,
        isChannelMember: false,
      }),
      channelId: null,
    };

  const facts = await loadChannelFacts(db, actorId, message.channel_id);
  return {
    ...decideMark(action, {
      message: {
        deleted: message.deleted_at !== null,
        topLevel: message.parent_id === null,
        system: message.kind !== "user",
      },
      workspaceId: facts.channel?.workspaceId ?? null,
      role: facts.role,
      canReadChannel: canReadChannel(facts),
      isChannelMember: facts.isChannelMember,
    }),
    channelId: message.channel_id,
  };
}

/**
 * `authorize()` for approving or declining a join request (AC-33): loads the request and the
 * actor's place in its channel with the service client, then decides. Returns the channel too,
 * for the audit row.
 */
export async function authorizeJoinRequest(
  db: Db,
  actorId: string,
  action: JoinRequestAction,
  resource: { requestId: string },
): Promise<Decision & { channelId: string | null; requesterId: string | null }> {
  const { data: request, error } = await db
    .from("join_request")
    .select("channel_id, workspace_id, requester_id, status, expires_at")
    .eq("id", resource.requestId)
    .maybeSingle();
  if (error) throw error;
  const facts = request ? await loadChannelFacts(db, actorId, request.channel_id) : null;
  const decision = decideJoinRequest(action, {
    request:
      request && facts?.channel
        ? {
            workspaceId: request.workspace_id,
            status: request.status,
            expired: Date.parse(request.expires_at) <= Date.now(),
          }
        : null,
    isChannelMember: facts?.isChannelMember ?? false,
    role: facts?.role ?? null,
  });
  return {
    ...decision,
    channelId: request?.channel_id ?? null,
    requesterId: request?.requester_id ?? null,
  };
}

// ── Direct messages (Slice 9; AC-42 to AC-45; docs/plans/slice-9.md Q-S9-5, Q-S9-7) ──────────────

/** A person as the DM rules see them: their role in the workspace, null when they aren't in it. */
export interface DmPerson {
  id: string;
  role: WorkspaceRole | null;
}

/** An order-free key for two people, for the set of pairs who share a channel. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * `private.may_message`: both are in the workspace; members and admins may message each other;
 * if either is a guest they must share a live channel (`shares`, a set of `pairKey`s).
 */
function mayMessage(a: DmPerson, b: DmPerson, shares: ReadonlySet<string>): boolean {
  if (a.id === b.id || a.role === null || b.role === null) return false;
  if (a.role !== "guest" && b.role !== "guest") return true;
  return shares.has(pairKey(a.id, b.id));
}

const distinct = (ids: readonly string[]) => new Set(ids).size === ids.length;

export interface StartDmFacts {
  workspaceId: string;
  actor: DmPerson;
  /** The other people asked for, in the order given. */
  targets: readonly DmPerson[];
  shares: ReadonlySet<string>;
}

/**
 * The decision for starting a direct message, in `start_dm`'s order: an outsider can't learn the
 * workspace exists; 1 to 7 other people, each once; someone not in the workspace, or whom the
 * caller may not message (for a group, any pair that includes a guest and shares no channel), is
 * `channel_not_found`, the same answer as for an unknown conversation (AC-44, AC-37).
 */
export function decideStartDm(facts: StartDmFacts): Decision {
  const { workspaceId, actor, targets, shares } = facts;
  if (actor.role === null)
    return { allowed: false, code: "workspace_not_found", workspaceId: null };
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId,
  });
  const ids = targets.map((t) => t.id);
  if (ids.length < 1 || ids.length > MAX_DM_PEOPLE - 1 || !distinct(ids) || ids.includes(actor.id))
    return deny("validation_failed");
  if (targets.some((t) => t.role === null)) return deny("channel_not_found");
  const people = [actor, ...targets];
  for (const [i, a] of people.entries())
    for (const b of people.slice(i + 1))
      if (!mayMessage(a, b, shares)) return deny("channel_not_found");
  return { allowed: true, workspaceId };
}

export interface AddParticipantsFacts {
  /** null when the conversation doesn't exist or is deleted. */
  channel: { workspaceId: string; kind: ChannelKind } | null;
  actorIsParticipant: boolean;
  actorRole: WorkspaceRole | null;
  /** Everyone in the conversation now, the actor included. */
  participants: readonly DmPerson[];
  additions: readonly DmPerson[];
  shares: ReadonlySet<string>;
}

/**
 * The decision for adding people to a group, in `add_dm_participants`' order. Only a participant
 * may know the conversation exists: an admin outside it is `channel_not_found` (AC-45). A
 * one-to-one can't be extended (Q-S9-7); at most 8 people in all (AC-43).
 */
export function decideAddParticipants(facts: AddParticipantsFacts): Decision {
  const { channel, participants, additions, shares } = facts;
  if (!channel) return { allowed: false, code: "channel_not_found", workspaceId: null };
  const { workspaceId } = channel;
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId,
  });
  if (channel.kind === "channel" || !facts.actorIsParticipant) return deny("channel_not_found");
  if (channel.kind === "dm") return deny("forbidden_role");
  const ids = additions.map((p) => p.id);
  if (ids.length < 1 || ids.length > MAX_DM_PEOPLE - 1 || !distinct(ids))
    return deny("validation_failed");
  if (additions.some((p) => p.role === null)) return deny("channel_not_found");
  const present = new Set(participants.map((p) => p.id));
  if (ids.some((id) => present.has(id))) return deny("already_member");
  const everyone = [...participants, ...additions];
  for (const added of additions)
    for (const other of everyone)
      if (other.id !== added.id && !mayMessage(added, other, shares))
        return deny("channel_not_found");
  if (everyone.length > MAX_DM_PEOPLE) return deny("limit_reached");
  return { allowed: true, workspaceId };
}

/**
 * The pairs among `ids` who are members of a common live channel (`kind = 'channel'`) of the
 * workspace, as `pairKey`s: what `private.may_message` asks for guests.
 */
async function loadShares(db: Db, workspaceId: string, ids: readonly string[]) {
  const shares = new Set<string>();
  const { data: members, error } = await db
    .from("channel_member")
    .select("channel_id, user_id")
    .eq("workspace_id", workspaceId)
    .in("user_id", [...ids]);
  if (error) throw error;
  const channelIds = [...new Set((members ?? []).map((m) => m.channel_id))];
  if (channelIds.length === 0) return shares;
  const { data: channels, error: channelError } = await db
    .from("channel")
    .select("id")
    .in("id", channelIds)
    .eq("kind", "channel")
    .is("deleted_at", null);
  if (channelError) throw channelError;
  const live = new Set((channels ?? []).map((c) => c.id));
  const byChannel = new Map<string, string[]>();
  for (const m of members ?? [])
    if (live.has(m.channel_id))
      byChannel.set(m.channel_id, [...(byChannel.get(m.channel_id) ?? []), m.user_id]);
  for (const users of byChannel.values())
    for (const [i, a] of users.entries())
      for (const b of users.slice(i + 1)) shares.add(pairKey(a, b));
  return shares;
}

async function loadPeople(db: Db, workspaceId: string, ids: readonly string[]) {
  const { data, error } = await db
    .from("workspace_member")
    .select("user_id, role")
    .eq("workspace_id", workspaceId)
    .in("user_id", [...ids]);
  if (error) throw error;
  const roles = new Map((data ?? []).map((row) => [row.user_id, row.role]));
  return ids.map((id): DmPerson => ({ id, role: roles.get(id) ?? null }));
}

/** `authorize()` for starting a direct message (AC-42 to AC-44): loads roles and shared channels. */
export async function authorizeStartDm(
  db: Db,
  actorId: string,
  resource: { workspaceId: string; userIds: readonly string[] },
): Promise<Decision> {
  const people = await loadPeople(db, resource.workspaceId, [actorId, ...resource.userIds]);
  const [actor, ...targets] = people;
  const shares =
    actor.role === null
      ? new Set<string>()
      : await loadShares(
          db,
          resource.workspaceId,
          people.map((p) => p.id),
        );
  return decideStartDm({
    workspaceId: resource.workspaceId,
    actor,
    targets,
    shares,
  });
}

/** `authorize()` for adding people to a group (AC-43): loads the conversation and who is in it. */
export async function authorizeAddParticipants(
  db: Db,
  actorId: string,
  resource: { channelId: string; userIds: readonly string[] },
): Promise<Decision> {
  const { data: channel, error } = await db
    .from("channel")
    .select("workspace_id, kind")
    .eq("id", resource.channelId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!channel)
    return decideAddParticipants({
      channel: null,
      actorIsParticipant: false,
      actorRole: null,
      participants: [],
      additions: [],
      shares: new Set(),
    });
  const { data: members, error: memberError } = await db
    .from("channel_member")
    .select("user_id")
    .eq("channel_id", resource.channelId);
  if (memberError) throw memberError;
  const memberIds = (members ?? []).map((m) => m.user_id);
  const everyone = await loadPeople(db, channel.workspace_id, [...memberIds, ...resource.userIds]);
  const roleOf = (id: string) => everyone.find((p) => p.id === id)?.role ?? null;
  const participants = memberIds.map((id): DmPerson => ({
    id,
    role: roleOf(id),
  }));
  const additions = resource.userIds.map((id): DmPerson => ({
    id,
    role: roleOf(id),
  }));
  const shares = await loadShares(db, channel.workspace_id, [...memberIds, ...resource.userIds]);
  return decideAddParticipants({
    channel: { workspaceId: channel.workspace_id, kind: channel.kind },
    actorIsParticipant: memberIds.includes(actorId),
    actorRole: roleOf(actorId),
    participants,
    additions,
    shares,
  });
}

/** `authorize()` for creating a channel in a workspace (AC-05). */
export async function authorizeCreateChannel(
  db: Db,
  actorId: string,
  resource: { workspaceId: string },
): Promise<Decision> {
  const { data, error } = await db
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", resource.workspaceId)
    .eq("user_id", actorId)
    .maybeSingle();
  if (error) throw error;
  return decideCreateChannel(resource.workspaceId, data?.role ?? null);
}

/** Workspace actions (docs/api.md §3.2). PRD §2.2 has no workspace rows. */
export type WorkspaceAction =
  | "workspace.create" // AC-04, AC-39: any signed-in user
  | "workspace.open"; // AC-03: a member of the workspace

export type WorkspaceDecision = { allowed: true } | { allowed: false; code: ErrorCode };

/**
 * The decision for a workspace action from the actor's role in it (null when not a member, or
 * for create, when there's no workspace yet). An outsider may not learn a workspace exists
 * (Q-S4-4), so open answers workspace_not_found and nothing is audited against it.
 */
export function decideWorkspace(
  action: WorkspaceAction,
  role: WorkspaceRole | null,
): WorkspaceDecision {
  switch (action) {
    case "workspace.create":
      return { allowed: true };
    case "workspace.open":
      return role ? { allowed: true } : { allowed: false, code: "workspace_not_found" };
  }
}

/** `authorize()` for opening a workspace (AC-03). */
export async function authorizeOpenWorkspace(
  db: Db,
  actorId: string,
  resource: { workspaceId: string },
): Promise<WorkspaceDecision> {
  const { data, error } = await db
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", resource.workspaceId)
    .eq("user_id", actorId)
    .maybeSingle();
  if (error) throw error;
  return decideWorkspace("workspace.open", data?.role ?? null);
}

/** Mention actions (AC-23). */
export type MentionAction = "mention.seen";

/**
 * Any signed-in user may mark mentions seen: `mark_mentions_seen` touches only the caller's own
 * rows and ignores other ids, so there's nothing else to check (docs/plans/slice-5.md 3.2).
 */
export function decideMention(_action: MentionAction, actorId: string | null): WorkspaceDecision {
  return actorId ? { allowed: true } : { allowed: false, code: "unauthenticated" };
}

/** Actions on a person's own notification state (Slice 11): opened activity items and do not disturb. */
export type OwnStateAction =
  | "activity.read"
  | "dnd.set"
  | "dnd.clear"
  | "status.set"
  | "status.clear"
  | "profile.update"
  | "preferences.update" // Slice 14: PATCH /api/me/preferences, PUT /api/me/dnd-schedule
  | "password.change" // Slice 14: POST /api/me/password (the current password is checked in the route)
  | "sessions.revoke" // Slice 14: POST /api/me/sessions/revoke-others
  | "thread.read"; // Slice 18: POST /api/threads/:id/read (AC-87)

/**
 * Any signed-in user may change their own activity read marks and do-not-disturb: the functions
 * touch only the caller's rows (and ignore messages they can't read), so there's nothing else to
 * check and nothing to audit (docs/plans/slice-11.md Q-S11-20).
 */
export function decideOwnState(_action: OwnStateAction, actorId: string | null): WorkspaceDecision {
  return actorId ? { allowed: true } : { allowed: false, code: "unauthenticated" };
}

/** Invitation actions: PRD §2.2 "Invite people to the workspace", admins only (RULE-2). */
export type InvitationAction = "invitation.create" | "invitation.resend";

/**
 * Admins only. A member or guest is denied against the workspace, so the denial is audited; an
 * outsider gets no workspace id, and for resend can't learn the invitation exists.
 */
export function decideInvitation(
  action: InvitationAction,
  workspaceId: string,
  role: WorkspaceRole | null,
): Decision {
  if (role === "admin") return { allowed: true, workspaceId };
  if (role === null)
    return {
      allowed: false,
      code: action === "invitation.resend" ? "invitation_not_found" : "forbidden_role",
      workspaceId: null,
    };
  return { allowed: false, code: "forbidden_role", workspaceId };
}

async function workspaceRole(db: Db, actorId: string, workspaceId: string) {
  const { data, error } = await db
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", actorId)
    .maybeSingle();
  if (error) throw error;
  return data?.role ?? null;
}

/** `authorize()` for inviting people to a workspace (AC-28). */
export async function authorizeCreateInvitation(
  db: Db,
  actorId: string,
  resource: { workspaceId: string },
): Promise<Decision> {
  const role = await workspaceRole(db, actorId, resource.workspaceId);
  return decideInvitation("invitation.create", resource.workspaceId, role);
}

/** `authorize()` for resending an invitation (AC-30): loads its workspace, then decides. */
export async function authorizeResendInvitation(
  db: Db,
  actorId: string,
  resource: { invitationId: string },
): Promise<Decision> {
  const { data, error } = await db
    .from("invitation")
    .select("workspace_id")
    .eq("id", resource.invitationId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { allowed: false, code: "invitation_not_found", workspaceId: null };
  const role = await workspaceRole(db, actorId, data.workspace_id);
  return decideInvitation("invitation.resend", data.workspace_id, role);
}
