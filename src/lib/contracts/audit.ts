/** Audit actions (ADR-0005). Slice 0 writes only `channel.post_denied`. */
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
  "invitation.created",
  "invitation.resent",
  "invitation.accepted",
  "invitation.expired",
  "member.role_changed",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
