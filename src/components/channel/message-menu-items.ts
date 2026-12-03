import {
  AlarmClock,
  Bell,
  Bookmark,
  CircleDot,
  Link as LinkIcon,
  MessageSquare,
  Pencil,
  Pin,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { REACTION_PALETTE } from "@/lib/contracts/reactions";
import type { Row } from "@/lib/messages/apply";

// AC-80 · the message's "More actions" menu as a list of item descriptors (docs/plans/slice-16.md
// §3.3, extension point E-1). The menu shows, in this order, every item whose `show` is true for
// the message; nothing in the component knows the items. A later slice adds an item with one entry
// here (and, when it needs new state, one field on MessageActionContext), for example Slice 18's
// "Follow thread" and "Mark unread" and Slice 19's "Remind me about this".

/** What the menu knows about a message and the person looking at it. */
export interface MessageActionContext {
  row: Row;
  /** The viewer wrote it and it's sent (AC-18). */
  own: boolean;
  /** "Reply in thread" applies (a top-level message in a list that opens threads, AC-20). */
  canReply: boolean;
  /** The viewer can post here and it's top-level (AC-60). */
  canPin: boolean;
  pinned: boolean;
  /** The viewer can read it (AC-61); false for an unsent row. */
  canSave: boolean;
  saved: boolean;
  /** A sent message: Copy link points at something that exists (AC-80, AC-49). */
  settled: boolean;
  /** Below `tablet` the bar shows only React and More, so Reply and Save move into the menu. */
  narrow: boolean;
  openThread: () => void;
  togglePin: () => void;
  toggleSave: () => void;
  copyLink: () => void;
  startEdit: () => void;
  askDelete: () => void;
  /** Slice 18 (AC-90): the message has a thread, or is followed (`canFollowRow`). */
  canFollow: boolean;
  following: boolean;
  toggleFollow: () => void;
  /** Slice 18 (AC-88): a member, on a live top-level message (`canMarkUnreadRow`). */
  canMarkUnread: boolean;
  markUnread: () => void;
  /** Slice 19 (AC-94): the viewer can read this sent message, so they can be reminded about it. */
  canRemind: boolean;
  /** Opens the "Remind me" dialog (presets and a custom time). */
  remindMe: () => void;
}

export interface MessageMenuItem {
  /** Stable id, also `data-action` on the item (tests, analytics). */
  id: string;
  label: (context: MessageActionContext) => string;
  icon: LucideIcon;
  show: (context: MessageActionContext) => boolean;
  run: (context: MessageActionContext) => void;
  /** Drawn in the danger colour (Delete). */
  danger?: boolean;
}

export const MESSAGE_MENU_ITEMS: readonly MessageMenuItem[] = [
  // In the bar from `tablet` up; in the menu below it (AC-80 narrow widths).
  {
    id: "reply",
    label: () => "Reply in thread",
    icon: MessageSquare,
    show: (c) => c.narrow && c.canReply,
    run: (c) => c.openThread(),
  },
  {
    id: "save",
    label: (c) => (c.saved ? "Remove from saved" : "Save message"),
    icon: Bookmark,
    show: (c) => c.narrow && c.canSave,
    run: (c) => c.toggleSave(),
  },
  // Slice 18 (AC-88, AC-90). Slice 19 inserts "Remind me about this" after these.
  {
    id: "mark-unread",
    label: () => "Mark unread",
    icon: CircleDot,
    show: (c) => c.canMarkUnread,
    run: (c) => c.markUnread(),
  },
  {
    id: "follow-thread",
    label: (c) => (c.following ? "Unfollow thread" : "Follow thread"),
    icon: Bell,
    show: (c) => c.canFollow,
    run: (c) => c.toggleFollow(),
  },
  // Slice 19 (AC-94): opens the reminder dialog.
  {
    id: "remind-me",
    label: () => "Remind me about this",
    icon: AlarmClock,
    show: (c) => c.canRemind,
    run: (c) => c.remindMe(),
  },
  {
    id: "pin",
    label: (c) => (c.pinned ? "Unpin message" : "Pin message"),
    icon: Pin,
    show: (c) => c.canPin,
    run: (c) => c.togglePin(),
  },
  {
    id: "copy-link",
    label: () => "Copy link",
    icon: LinkIcon,
    show: (c) => c.settled,
    run: (c) => c.copyLink(),
  },
  {
    id: "edit",
    label: () => "Edit message",
    icon: Pencil,
    show: (c) => c.own,
    run: (c) => c.startEdit(),
  },
  {
    id: "delete",
    label: () => "Delete message",
    icon: Trash2,
    show: (c) => c.own,
    run: (c) => c.askDelete(),
    danger: true,
  },
];

/** The items to show for this message, in order (AC-80: only actions the person may take). */
export function menuItemsFor(
  context: MessageActionContext,
  items: readonly MessageMenuItem[] = MESSAGE_MENU_ITEMS,
): MessageMenuItem[] {
  return items.filter((item) => item.show(context));
}

/**
 * AC-105 · the action sheet's items on a phone: the narrow menu (Reply in thread and Save included),
 * from the same list and filters as the desktop menu, so there is no second list to keep in step.
 */
export function sheetItems(context: Omit<MessageActionContext, "narrow">): MessageMenuItem[] {
  return menuItemsFor({ ...context, narrow: true });
}

/** AC-105 · the sheet's row of quick reactions: the first six of the palette (Q-S8-3). */
export const QUICK_REACTIONS = REACTION_PALETTE.slice(0, 6);
