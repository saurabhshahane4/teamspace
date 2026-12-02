import {
  Bookmark,
  Link as LinkIcon,
  MessageSquare,
  Pencil,
  Pin,
  Trash2,
  type LucideIcon,
} from "lucide-react";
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
  // Slice 18 inserts "Mark unread" and "Follow thread" here; Slice 19 "Remind me about this".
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
