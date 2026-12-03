"use client";

import { Bookmark, MessageSquare, MoreHorizontal } from "lucide-react";
import { useToast } from "@/components/toast/toast-provider";
import { useParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { activityHref } from "@/lib/activity/href";
import { useReactions } from "@/lib/reactions/provider";
import { EmojiPicker } from "./emoji-picker";
import {
  menuItemsFor,
  QUICK_REACTIONS,
  sheetItems,
  type MessageActionContext,
  type MessageMenuItem,
} from "./message-menu-items";
import { ReactionPicker } from "./reactions";

export { MESSAGE_MENU_ITEMS, type MessageActionContext } from "./message-menu-items";

const ACTION =
  "flex size-control-sm items-center justify-center rounded-md text-ink-muted hover:bg-ink-muted/15 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/** Matches the `tablet` breakpoint (tokens: bp-tablet). */
const WIDE = "(min-width: 768px)";

/**
 * AC-80 · the message action bar: React, Reply in thread, Save and More, at the message's top
 * right on hover or focus. Every control is a button in the tab order, so the bar appears as soon
 * as the keyboard reaches it.
 *
 * AC-105 (Slice 21): below `tablet`, and on any touch screen (a tablet has no hover, MR-10), there
 * is no bar. One small "More actions" button sits at the message's top right, and it (or a long
 * press on the message, `sheetOpen`) opens the action sheet: quick reactions, the emoji picker and
 * every allowed item of the More menu (`sheetItems`).
 */
export function MessageActionBar({
  context,
  canReact,
  sheetOpen = false,
  onSheetOpenChange = () => {},
}: {
  context: Omit<MessageActionContext, "narrow">;
  canReact: boolean;
  /** AC-105: the action sheet is open (the narrow More button or a long press). */
  sheetOpen?: boolean;
  onSheetOpenChange?: (open: boolean) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const toast = useToast();
  const { row, canReply, canSave, saved } = context;
  const { workspaceId } = useParams<{ workspaceId: string }>();

  const withCopy: Omit<MessageActionContext, "narrow"> = {
    ...context,
    copyLink: () => {
      // The AC-49 open-at-message link; it opens only for people who can read the message.
      const href = activityHref(workspaceId, row);
      // AC-100: "Link copied", or an error toast.
      void copyText(new URL(href, window.location.origin).toString()).then((ok) =>
        toast.show(
          ok
            ? { id: "link-copied", message: "Link copied" }
            : { id: "link-copied", message: "Couldn't copy the link.", tone: "error" },
        ),
      );
    },
  };
  const anyItem =
    menuItemsFor({ ...withCopy, narrow: true }).length > 0 ||
    menuItemsFor({ ...withCopy, narrow: false }).length > 0;
  if (!canReact && !canReply && !canSave && !anyItem) return null;

  return (
    <>
      <div
        role="group"
        aria-label="Message actions"
        data-action-bar
        data-open={menuOpen || undefined}
        className="pointer-events-none absolute -top-400 right-200 z-10 flex items-center gap-050 rounded-md border border-ink-muted/30 bg-surface p-050 opacity-0 shadow-hover group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 data-open:pointer-events-auto data-open:z-30 data-open:opacity-100 max-tablet:hidden touch:hidden"
      >
        {canReact && <ReactionPicker messageId={row.id} />}
        {canReply && (
          <button
            type="button"
            aria-label="Reply in thread"
            onClick={context.openThread}
            className={`${ACTION} max-tablet:hidden`}
          >
            <MessageSquare aria-hidden size={16} />
          </button>
        )}
        {canSave && (
          <button
            type="button"
            aria-label={saved ? "Remove from saved" : "Save message"}
            onClick={context.toggleSave}
            className={`${ACTION} max-tablet:hidden`}
          >
            <Bookmark aria-hidden size={16} className={saved ? "fill-current" : undefined} />
          </button>
        )}
        {anyItem && <MoreMenu context={withCopy} onOpenChange={setMenuOpen} />}
      </div>
      {/* AC-105: below `tablet`, and on any touch screen (no hover there, MR-10), one button (44 px
    hit area) and the action sheet. */}
      <button
        type="button"
        aria-label="More actions"
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        data-sheet-trigger
        onClick={() => onSheetOpenChange(true)}
        className="hit-area absolute top-0 right-0 hidden size-control-sm items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus max-tablet:flex touch:flex"
      >
        <MoreHorizontal aria-hidden size={16} />
      </button>
      {/* Mounted only while open: one dialog on the page, not one per message. */}
      {sheetOpen && (
        <ActionSheet
          context={withCopy}
          canReact={canReact}
          open
          onClose={() => onSheetOpenChange(false)}
        />
      )}
    </>
  );
}

/**
 * AC-105 · the action sheet (a bottom sheet below `tablet`, a modal dialog): a row of six quick
 * reactions and the emoji picker (for someone who can react, AC-46), then every item of the More
 * menu the person may use, in a WAI-ARIA menu (↑/↓, Home, End). Esc, the scrim or an item closes
 * it; focus goes back to the More actions button unless the item moved it (Edit, Delete).
 */
function ActionSheet({
  context,
  canReact,
  open,
  onClose,
}: {
  context: Omit<MessageActionContext, "narrow">;
  canReact: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reactions = useReactions();
  const id = useId();
  const items = open ? sheetItems(context) : [];

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      element.querySelector<HTMLElement>("[data-quick-reaction], [role=menuitem]")?.focus();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  // A tap on the scrim (the dialog's backdrop) closes it; the sheet's controls handle their own.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const onClick = (event: MouseEvent) => {
      if (event.target !== element) return;
      const box = element.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      ) {
        element.close();
      }
    };
    element.addEventListener("click", onClick);
    return () => element.removeEventListener("click", onClick);
  }, []);

  // Closed through the parent's state too: an item can unmount the row's bar (Edit) before the
  // dialog's close event arrives, and the sheet must not come back when the bar does.
  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  function react(emoji: string) {
    dismiss();
    reactions?.toggle(context.row.id, emoji);
  }

  function run(item: MessageMenuItem) {
    dismiss();
    item.run({ ...context, narrow: true });
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const all = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const focus = (n: number) => all[(n + all.length) % all.length]?.focus();
    const moves: Record<string, () => void> = {
      ArrowDown: () => focus(at + 1),
      ArrowUp: () => focus(at - 1),
      Home: () => focus(0),
      End: () => focus(all.length - 1),
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    moves[event.key]();
  }

  return (
    <dialog
      ref={dialog}
      data-sheet="bottom"
      data-action-sheet
      aria-labelledby={`${id}-title`}
      onClose={(event) => {
        // React passes a nested dialog's close up the tree; only the sheet's own counts.
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        // Esc closes the sheet only, not also marking the conversation read (AC-63).
        if (event.key === "Escape") event.stopPropagation();
      }}
      className="m-auto w-full max-w-sm overflow-y-auto rounded-lg bg-surface p-300 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <h2 id={`${id}-title`} className="sr-only">
        Message actions
      </h2>
      {canReact && reactions?.canReact && (
        <div
          role="group"
          aria-label="Quick reactions"
          className="mb-200 flex items-center justify-between gap-050 border-b border-ink-muted/30 pb-200"
        >
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              data-quick-reaction
              aria-label={emoji}
              onClick={() => react(emoji)}
              className="title flex size-touch items-center justify-center rounded-pill bg-ink-muted/10 hover:bg-ink-muted/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <span aria-hidden>{emoji}</span>
            </button>
          ))}
          <EmojiPicker label="More reactions" onPick={react} />
        </div>
      )}
      {items.length > 0 && (
        <div
          role="menu"
          tabIndex={-1}
          aria-label="More actions"
          onKeyDown={onMenuKeyDown}
          className="flex flex-col"
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-action={item.id}
                onClick={() => run(item)}
                className={`body flex h-touch items-center gap-300 rounded-md px-300 text-left hover:bg-ink-muted/15 focus-visible:bg-ink-muted/15 focus-visible:outline-none ${item.danger ? "text-danger" : "text-ink"}`}
              >
                <Icon aria-hidden size={18} className="shrink-0" />
                {item.label({ ...context, narrow: true })}
              </button>
            );
          })}
        </div>
      )}
    </dialog>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * AC-80 · "More actions": a WAI-ARIA menu button. ↑/↓ move (wrapping), Home and End jump, Enter or
 * Space runs an item, Esc and Tab close it; focus returns to the button unless the item moved it
 * (Edit focuses the editor, Delete opens its dialog).
 */
function MoreMenu({
  context,
  onOpenChange,
}: {
  context: Omit<MessageActionContext, "narrow">;
  onOpenChange: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState<{ narrow: boolean; upward: boolean } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const setOpen = (next: { narrow: boolean; upward: boolean } | null) => {
    setOpenState(next);
    onOpenChange(next !== null);
  };
  const items = open ? menuItemsFor({ ...context, narrow: open.narrow }) : [];

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) {
        setOpenState(null);
        onOpenChange(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, onOpenChange]);

  function close(refocus: boolean) {
    setOpen(null);
    if (refocus) trigger.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const all = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const focus = (n: number) => all[(n + all.length) % all.length]?.focus();
    switch (event.key) {
      case "Escape":
        event.preventDefault(); // so Esc doesn't also mark the conversation read (AC-63)
        event.stopPropagation();
        close(true);
        return;
      case "Tab":
        close(false);
        return;
      case "ArrowDown":
        event.preventDefault();
        focus(at + 1);
        return;
      case "ArrowUp":
        event.preventDefault();
        focus(at - 1);
        return;
      case "Home":
        event.preventDefault();
        focus(0);
        return;
      case "End":
        event.preventDefault();
        focus(all.length - 1);
        return;
    }
  }

  function toggle() {
    if (open) return close(false);
    const narrow = !window.matchMedia(WIDE).matches;
    const edge = trigger.current?.closest("section, aside")?.getBoundingClientRect().bottom;
    const below = trigger.current?.getBoundingClientRect().bottom ?? 0;
    setOpen({ narrow, upward: edge !== undefined && edge - below < 220 });
  }

  return (
    <span className="relative flex">
      <button
        ref={trigger}
        type="button"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? id : undefined}
        onClick={() => toggle()}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            toggle();
          }
        }}
        className={ACTION}
      >
        <MoreHorizontal aria-hidden size={16} />
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          tabIndex={-1}
          aria-label="More actions"
          onKeyDown={onKeyDown}
          className={`absolute right-0 z-20 flex w-max min-w-48 flex-col rounded-md border border-ink-muted/30 bg-surface py-100 shadow-menu ${open.upward ? "bottom-full mb-100" : "top-full mt-100"}`}
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-action={item.id}
                onClick={() => {
                  // Edit and Delete move focus themselves; the rest hand it back to the button.
                  close(item.id !== "edit" && item.id !== "delete");
                  item.run({ ...context, narrow: open.narrow });
                }}
                className={`body flex h-control items-center gap-200 px-300 text-left hover:bg-ink-muted/15 focus-visible:bg-ink-muted/15 focus-visible:outline-none ${item.danger ? "text-danger" : "text-ink"}`}
              >
                <Icon aria-hidden size={16} className="shrink-0" />
                {item.label({ ...context, narrow: open.narrow })}
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}
