"use client";

import { Smile } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { loadEmoji, matchEmoji, type EmojiEntry } from "@/lib/emoji/shortcodes";

// AC-92 · the composer's emoji picker (docs/screens.md SCR-04 "Emoji picker"). A popover with a
// search field that controls a list of emoji (WAI-ARIA combobox + listbox): typing filters by
// shortcode or name, arrows move through the grid (←/→ one, ↑/↓ a row), Enter inserts, Esc closes
// and returns focus to the button. Each option's name is the emoji's description and shortcode, so
// a screen reader reads "party popper, :tada:". Standard Unicode emoji only (Q-S19-8).

const COLUMNS = 8;
const SHOWN = 64;

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<EmojiEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const wrapper = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const searchId = useId();

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    let cancelled = false;
    loadEmoji().then(
      (entries) => !cancelled && setList(entries),
      () => !cancelled && setFailed(true),
    );
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const q = query.trim().replace(/^:|:$/g, "");
  const shown = list ? (q ? matchEmoji(list, q, SHOWN) : list.slice(0, SHOWN)) : [];
  const current = shown.length > 0 ? Math.min(active, shown.length - 1) : -1;
  const optionId = (index: number) => `${listId}-${index}`;

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function choose(entry: EmojiEntry) {
    setOpen(false);
    setQuery("");
    onPick(entry.emoji);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (shown.length === 0) return;
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: COLUMNS,
      ArrowUp: -COLUMNS,
    };
    if (event.key in step) {
      event.preventDefault();
      setActive(Math.max(0, Math.min(shown.length - 1, current + step[event.key])));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      choose(shown[current]);
    }
  }

  return (
    <span ref={wrapper} className="relative flex">
      <button
        ref={trigger}
        type="button"
        aria-label="Insert emoji"
        aria-haspopup="dialog"
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()} // keep the text area's selection
        onClick={() => (open ? close() : setOpen(true))}
        className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <Smile aria-hidden size={16} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Emoji"
          className="absolute bottom-full left-0 z-30 mb-100 w-80 max-w-[calc(100vw-2rem)] rounded-md border border-ink-muted bg-surface p-200 shadow-modal"
        >
          <label htmlFor={searchId} className="sr-only">
            Search emoji
          </label>
          <input
            ref={search}
            id={searchId}
            type="search"
            role="combobox"
            aria-expanded={shown.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? optionId(current) : undefined}
            placeholder="Search emoji"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className="body mb-200 h-control w-full rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          />
          <p role="status" className="sr-only">
            {list === null
              ? failed
                ? "Couldn't load emoji."
                : "Loading emoji"
              : `${shown.length} emoji`}
          </p>
          {failed && (
            <p role="alert" className="small text-danger">
              Couldn&apos;t load emoji. Try again.
            </p>
          )}
          {list !== null && shown.length === 0 && (
            <p className="small p-200 text-ink-muted">No emoji found</p>
          )}
          <ul
            id={listId}
            role="listbox"
            aria-label="Emoji"
            className="grid max-h-48 grid-cols-8 gap-050 overflow-y-auto"
          >
            {shown.map((entry, index) => (
              <li
                key={entry.emoji}
                id={optionId(index)}
                role="option"
                aria-selected={index === current}
                aria-label={`${entry.description}, :${entry.names[0]}:`}
                title={`:${entry.names[0]}:`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(entry);
                }}
                className="body flex size-control cursor-pointer items-center justify-center rounded-md hover:bg-sidebar-hover aria-selected:bg-accent/15 aria-selected:outline-2 aria-selected:outline-accent"
              >
                <span aria-hidden>{entry.emoji}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}
