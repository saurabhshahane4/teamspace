import type { ChannelView } from "@/lib/contracts/channels";

// Which SCR-04 state a ChannelView puts the channel page in (docs/screens.md SCR-04, handoff §2
// Composer "disabled-with-reason"). The "not found" state has no ChannelView (404, AC-37).
export type ChannelAccess =
  | { kind: "member" }
  | { kind: "not-member"; reason: string }
  | { kind: "can-join"; reason: string; detail?: string }
  // Slice 7 (AC-32, AC-33; screens.md SCR-04 "Request states in detail"):
  | { kind: "can-request"; reason: string }
  | { kind: "request-pending"; reason: string; detail: string }
  /** `retryAt`: when they may ask again (epoch ms), the decline + 7 days. */
  | { kind: "request-declined"; reason: string; retryAt: number };

/** `now` is when the view was read; `retryAfter` counts from it. */
export function accessOf(view: ChannelView, now: number = Date.now()): ChannelAccess {
  if (view.membership === "member") return { kind: "member" };
  const reason = `You're not a member of #${view.name}`;
  if (view.canJoin) {
    // AC-14 (6): an admin's join of a private channel is audited, and the UI says so. Admins
    // get "Join channel" rather than "Request to join" (ADR-0010).
    return view.visibility === "private"
      ? { kind: "can-join", reason, detail: "Joining is logged." }
      : { kind: "can-join", reason };
  }
  // A view without joinRequest offers no request (it predates Slice 7, or isn't private).
  if (view.joinRequest === undefined || view.visibility !== "private")
    return { kind: "not-member", reason };
  if (view.joinRequest === null) return { kind: "can-request", reason };
  if (view.joinRequest.status === "pending")
    return {
      kind: "request-pending",
      reason,
      detail: "A channel member needs to approve your request.",
    };
  return {
    kind: "request-declined",
    reason,
    retryAt: now + (view.joinRequest.retryAfter ?? 0) * 1000,
  };
}

/**
 * AC-33: the declined state's detail line, with the date the requester may ask again in their
 * locale ("5 December 2026"). `locale` and `timeZone` default to the viewer's.
 */
export function declinedDetail(retryAt: number, locale?: string, timeZone?: string): string {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone }).format(retryAt);
  return `Your request wasn't approved. You can ask again on ${date}.`;
}
