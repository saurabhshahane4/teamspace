/**
 * Error codes of the API (docs/api.md §2). Adding a code means adding it to the table there too;
 * errors.test.ts checks that the two match. Clients map `code` to UI and never parse `message`.
 */
export const ERRORS = {
  validation_failed: { status: 400, message: "Some fields are missing or invalid." },
  invalid_credentials: { status: 400, message: "Email or password is incorrect" },
  unauthenticated: { status: 401, message: "Sign in to continue." },
  forbidden_origin: { status: 403, message: "This request came from another site." },
  member_deactivated: { status: 403, message: "Your access to this workspace was turned off." },
  not_a_member: { status: 403, message: "You're not a member of this channel." },
  forbidden_role: { status: 403, message: "Your role can't do this." },
  channel_not_found: { status: 404, message: "Channel not found." },
  message_not_found: { status: 404, message: "Message not found." },
  attachment_not_found: { status: 404, message: "File not found." },
  join_request_not_found: { status: 404, message: "Join request not found." },
  invitation_not_found: { status: 404, message: "This invitation link isn't valid." },
  invite_link_not_found: { status: 404, message: "This invite link isn't valid." },
  workspace_not_found: { status: 404, message: "Workspace not found." },
  // Slice 17 (AC-83 to AC-85): personal sidebar sections.
  section_not_found: { status: 404, message: "Section not found." },
  // Slice 19 (AC-93)
  scheduled_not_found: { status: 404, message: "Scheduled message not found." },
  channel_name_taken: { status: 409, message: "That channel name is already taken." },
  // ADR-0031 (AC-76): signing up on an invite link with an email that already has an account.
  account_exists: {
    status: 409,
    message: "An account with this email already exists. Sign in to join.",
  },
  already_member: { status: 409, message: "Already a member." },
  last_admin: { status: 409, message: "A workspace needs at least one admin." },
  // Slice 17 (AC-85).
  section_name_taken: { status: 409, message: "You already have a section with that name." },
  request_pending: { status: 409, message: "A request is already pending." },
  request_cooldown: { status: 409, message: "Your request wasn't approved. Try again later." },
  attachment_not_ready: { status: 409, message: "That file hasn't finished uploading." },
  limit_reached: { status: 409, message: "The limit has been reached." },
  // Slice 19 (AC-93)
  scheduled_not_pending: { status: 409, message: "This message has already been sent." },
  invitation_expired: { status: 410, message: "This invitation has expired." },
  invite_link_expired: {
    status: 410,
    message: "This invite link has expired. Ask an admin for a new one.",
  },
  join_request_expired: { status: 410, message: "This join request has expired." },
  message_too_long: { status: 413, message: "Messages can be up to 4,000 characters." },
  file_too_large: { status: 413, message: "Files can be up to 25 MB." },
  invalid_parent: { status: 422, message: "You can't reply to that message." },
  too_many_files: { status: 422, message: "You can attach up to 10 files." },
  file_type_mismatch: { status: 422, message: "That file isn't the kind of image its name says." },
  rate_limited: { status: 429, message: "Too many requests. Try again shortly." },
  internal_error: { status: 500, message: "Something went wrong." },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERRORS;

/** The body of every error response (docs/api.md §2). */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    fields?: Record<string, string>;
    retryAfter?: number;
  };
}
