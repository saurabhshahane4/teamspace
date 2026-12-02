// AC-99 · the person hover card's rules, as pure functions: when it offers "Message" (AC-44) and
// where it sits.

import type { WorkspaceRole } from "@/lib/contracts/messages";

/** Hovering opens the card after this long; leaving closes it after `HOVER_CLOSE_MS`. */
export const HOVER_OPEN_MS = 500;
export const HOVER_CLOSE_MS = 150;

/**
 * AC-44: members and admins can message any member or admin, and a guest they share a channel
 * with; a guest can message only people they share a channel with. Never yourself (the card says
 * so instead), a deactivated person, or someone with no role here (`targetRole` null).
 */
export function canMessage({
  own,
  deactivated,
  viewerRole,
  targetRole,
  sharesChannel,
}: {
  own: boolean;
  deactivated: boolean;
  viewerRole: WorkspaceRole;
  targetRole: WorkspaceRole | null;
  sharesChannel: boolean;
}): boolean {
  if (own || deactivated || targetRole === null) return false;
  if (viewerRole === "guest" || targetRole === "guest") return sharesChannel;
  return true;
}

const MARGIN = 16;
const GAP = 4;

/** Below the trigger, or above it when it wouldn't fit; always inside the window. */
export function cardPosition(
  trigger: { left: number; top: number; bottom: number },
  viewport: { width: number; height: number },
  size: { width: number; height: number },
): { left: number; top: number } {
  const left = Math.max(MARGIN, Math.min(trigger.left, viewport.width - size.width - MARGIN));
  const below = trigger.bottom + GAP;
  const top =
    below + size.height > viewport.height - MARGIN && trigger.top - GAP - size.height >= MARGIN
      ? trigger.top - GAP - size.height
      : below;
  return { left, top };
}
