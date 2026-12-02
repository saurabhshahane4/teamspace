"use client";

import { Bookmark, Check, MessageSquare, MoreHorizontal } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { activityHref } from "@/lib/activity/href";
import { menuItemsFor, type MessageActionContext } from "./message-menu-items";
import { ReactionPicker } from "./reactions";

export { MESSAGE_MENU_ITEMS, type MessageActionContext } from "./message-menu-items";

const ACTION =
  "flex size-control-sm items-center justify-center rounded-md text-ink-muted hover:bg-ink-muted/15 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/** Matches the `tablet` breakpoint (tokens: bp-tablet). */
const WIDE = "(min-width: 768px)";

/**
 * AC-80 · the message action bar: React, Reply in thread, Save and More, at the message's top
 * right on hover or focus. Below `tablet` it is always shown and holds only React and More; Reply
 * and Save are then in the menu (docs/plans/slice-16.md Q-S16-3). Every control is a button in
 * the tab order, so the bar appears as soon as the keyboard reaches it.
 */
export function MessageActionBar({
  context,
  canReact,
}: {
  context: Omit<MessageActionContext, "narrow">;
  canReact: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const { row, canReply, canSave, saved } = context;
  const { workspaceId } = useParams<{ workspaceId: string }>();

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const withCopy: Omit<MessageActionContext, "narrow"> = {
    ...context,
    copyLink: () => {
      // The AC-49 open-at-message link; it opens only for people who can read the message.
      const href = activityHref(workspaceId, row);
      void copyText(new URL(href, window.location.origin).toString()).then((ok) =>
        setCopied(ok ? "ok" : "failed"),
      );
    },
  };
  const anyItem =
    menuItemsFor({ ...withCopy, narrow: true }).length > 0 ||
    menuItemsFor({ ...withCopy, narrow: false }).length > 0;
  if (!canReact && !canReply && !canSave && !anyItem) return null;

  return (
    <div
      role="group"
      aria-label="Message actions"
      data-action-bar
      data-open={menuOpen || undefined}
      className="z-10 flex items-center gap-050 rounded-md border border-ink-muted/30 bg-surface p-050 shadow-hover data-open:z-30 tablet:pointer-events-none tablet:absolute tablet:-top-400 tablet:right-200 tablet:opacity-0 tablet:group-hover:pointer-events-auto tablet:group-hover:opacity-100 tablet:group-focus-within:pointer-events-auto tablet:group-focus-within:opacity-100 tablet:data-open:pointer-events-auto tablet:data-open:opacity-100 max-tablet:col-start-2 max-tablet:w-max"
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
      <span role="status" className="small whitespace-nowrap text-ink-muted empty:hidden">
        {copied === "ok" ? (
          <span className="flex items-center gap-050 px-100">
            <Check aria-hidden size={12} />
            Link copied
          </span>
        ) : copied === "failed" ? (
          <span className="px-100 text-danger">Couldn&apos;t copy the link.</span>
        ) : null}
      </span>
    </div>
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
