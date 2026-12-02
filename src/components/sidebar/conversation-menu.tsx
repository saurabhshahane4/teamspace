"use client";

import { MoreHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/** One choice of a small menu. */
export interface MenuChoice {
  label: string;
  onSelect: () => void;
}

export interface MenuGroup {
  /** Shown above the group and used as its accessible name (e.g. "Move to…"). */
  label?: string;
  choices: MenuChoice[];
}

const item =
  "flex w-full items-center gap-150 rounded-sm px-200 py-100 text-left body text-ink hover:bg-ink-muted/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * A button that opens a small menu (WAI-ARIA menu button): Enter, Space or a click opens it with
 * the first item focused; ↑ and ↓ move, Home and End jump, Escape or Tab closes it and focus returns
 * to the button. Used for a sidebar row's "More options" (star, "Move to…"; AC-84, AC-85) and a
 * personal section's options (rename, delete).
 */
export function MenuButton({
  label,
  groups,
  icon = <MoreHorizontal aria-hidden size={14} />,
  className = "",
}: {
  /** The button's accessible name, e.g. "More options for general". */
  label: string;
  groups: MenuGroup[];
  icon?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  const items = () =>
    Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function close(focusButton = true) {
    setOpen(false);
    if (focusButton) button.current?.focus();
  }

  function onMenuKey(event: KeyboardEvent) {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (index: number) => list[(index + list.length) % list.length]?.focus();
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(list.length - 1);
    else if (event.key === "Escape") close();
    else if (event.key === "Tab") return setOpen(false);
    else return;
    event.preventDefault();
  }

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`flex size-control items-center justify-center rounded-sm text-sidebar-text hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus ${className}`}
      >
        {icon}
      </button>
      {open && (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onMenuKey}
          className="absolute right-0 top-full z-20 mt-100 flex w-56 flex-col gap-100 rounded-md border border-ink-muted bg-surface p-100 shadow-menu"
        >
          {groups.map((group, index) =>
            group.choices.length === 0 ? null : (
              <div
                key={group.label ?? index}
                role="group"
                aria-labelledby={group.label ? `${id}-group-${index}` : undefined}
                className={index > 0 ? "border-t border-ink-muted pt-100" : undefined}
              >
                {group.label && (
                  <p
                    id={`${id}-group-${index}`}
                    role="presentation"
                    className="small px-200 py-100 text-ink-muted"
                  >
                    {group.label}
                  </p>
                )}
                {group.choices.map((choice) => (
                  <button
                    key={choice.label}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      close();
                      choice.onSelect();
                    }}
                    className={item}
                  >
                    <span className="min-w-0 flex-1 truncate">{choice.label}</span>
                  </button>
                ))}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
