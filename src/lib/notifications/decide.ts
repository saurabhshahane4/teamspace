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
  /**
   * A mention (`mention.created`), a message in one of their conversations (`dm.message.created`)
   * or a reply in a thread they are in (`activity.created`, Slice 14).
   */
  kind: NotifyKind;
  /**
   * The person wants this kind (AC-67, Q-S14-4); true when absent. It filters browser notifications
   * only: Activity keeps everything.
   */
  typeEnabled?: boolean;
  /** The message's channel or conversation is muted (AC-53). */
  muted: boolean;
}

export type NotifyKind = "mention" | "dm" | "reply";

export type NotifyDecision =
  | { show: true }
  | { show: false; reason: "off" | "permission" | "own" | "type" | "focused" | "dnd" | "muted" };

/** The person's three switches (profile.notify_dms, notify_mentions, notify_replies). */
export interface NotifyKinds {
  notifyDms: boolean;
  notifyMentions: boolean;
  notifyReplies: boolean;
}

/** Whether a kind is on; every kind is on until the preferences are known. */
export function kindEnabled(kinds: NotifyKinds | null, kind: NotifyKind): boolean {
  if (!kinds) return true;
  if (kind === "dm") return kinds.notifyDms;
  if (kind === "mention") return kinds.notifyMentions;
  return kinds.notifyReplies;
}

/**
 * Checks in a fixed order, so the reason is always the first that applies. A mention in a muted
 * channel still notifies (AC-53); do not disturb stops everything, mentions too (AC-54); the
 * person's own message never notifies.
 */
export function decideNotification(input: NotifyInput): NotifyDecision {
  if (!input.optedIn) return { show: false, reason: "off" };
  if (input.permission !== "granted") return { show: false, reason: "permission" };
  if (input.authorId === input.viewerId) return { show: false, reason: "own" };
  if (input.typeEnabled === false) return { show: false, reason: "type" };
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
