/**
 * Audit actions (ADR-0005). Slice 0 writes only `channel.post_denied`. The `dm.*` ones (Slice 9,
 * Q-S9-9) are written without message text; `dm.denied` is a refused start or add.
 */
export const AUDIT_ACTIONS = [
  "channel.post_denied",
  "channel.read_denied",
  "channel.admin_joined",
  "channel.member_added",
  "channel.member_removed",
  "channel.left",
  "channel.created",
  "channel.visibility_changed",
  "join_request.created",
  "join_request.approved",
  "join_request.declined",
  "reaction.denied",
  "attachment.denied",
  "pin.denied",
  "saved.denied",
  "channel.topic_denied",
  "channel.mute_denied",
  "dm.created",
  "dm.participant_added",
  "dm.left",
  "dm.denied",
  "invitation.created",
  "invitation.resent",
  "invitation.accepted",
  "invitation.expired",
  "member.role_changed",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
