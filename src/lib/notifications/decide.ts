// AC-52, AC-53, AC-54 · whether a tab shows a browser notification (ADR-0019). Pure: every input is
// a fact the tab already has, so the rules are tested without a browser.

export type NotifyPermission = "granted" | "denied" | "default" | "unsupported";

export interface NotifyInput {
  /** The person turned notifications on in this browser (Q-S11-9). */
  optedIn: boolean;
  permission: NotifyPermission;
  /** Any teamspace tab of this browser has focus, this one included (Q-S11-22). */
  anyTabFocused: boolean;
  dndActive: boolean;
  viewerId: string;
  authorId: string;
  /** A mention (`mention.created`) or a message in one of their conversations (`dm.message.created`). */
  kind: "mention" | "dm";
  /** The message's channel or conversation is muted (AC-53). */
  muted: boolean;
}

export type NotifyDecision =
  | { show: true }
  | { show: false; reason: "off" | "permission" | "own" | "focused" | "dnd" | "muted" };

/**
 * Checks in a fixed order, so the reason is always the first that applies. A mention in a muted
 * channel still notifies (AC-53); do not disturb stops everything, mentions too (AC-54); the
 * person's own message never notifies.
 */
export function decideNotification(input: NotifyInput): NotifyDecision {
  if (!input.optedIn) return { show: false, reason: "off" };
  if (input.permission !== "granted") return { show: false, reason: "permission" };
  if (input.authorId === input.viewerId) return { show: false, reason: "own" };
  if (input.anyTabFocused) return { show: false, reason: "focused" };
  if (input.dndActive) return { show: false, reason: "dnd" };
  if (input.muted && input.kind !== "mention") return { show: false, reason: "muted" };
  return { show: true };
}

/** The person's `do_not_disturb` row, if one is in force for them. */
export interface DndState {
  until: string | null;
}

/** On when there is a row without an end, or with an end still ahead (an unreadable time is off). */
export function isDndActive(dnd: DndState | null, now: number): boolean {
  if (!dnd) return false;
  if (dnd.until === null) return true;
  const at = Date.parse(dnd.until);
  return Number.isFinite(at) && at > now;
}
