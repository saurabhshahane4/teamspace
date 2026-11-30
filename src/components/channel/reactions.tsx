"use client";

import { SmilePlus } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { REACTION_PALETTE } from "@/lib/contracts/reactions";
import { chipsOf, whoReacted, type Chip } from "@/lib/reactions/chips";
import { useReactions } from "@/lib/reactions/provider";

// AC-46 · reactions under a message (handoff MessageRow "with reactions"; screens.md SCR-04).

/**
 * The chips under a message: emoji and count, highlighted when the viewer reacted (accent), a
 * toggle on click. Who reacted shows on hover and on keyboard focus (a tooltip the chip is
 * described by). Previewers of a public channel see the chips but can't toggle them.
 */
export function MessageReactions({ messageId }: { messageId: string }) {
  const reactions = useReactions();
  const watch = reactions?.watch;
  useEffect(() => watch?.(messageId), [watch, messageId]);
  if (!reactions) return null;
  const chips = chipsOf(reactions.reactionsOf(messageId), reactions.viewerId);
  if (chips.length === 0) return null;
  return (
    <div role="group" aria-label="Reactions" className="mt-100 flex flex-wrap gap-100">
      {chips.map((chip) => (
        <ReactionChip
          key={chip.emoji}
          chip={chip}
          canReact={reactions.canReact}
          onToggle={() => reactions.toggle(messageId, chip.emoji)}
        />
      ))}
    </div>
  );
}

function ReactionChip({
  chip,
  canReact,
  onToggle,
}: {
  chip: Chip;
  canReact: boolean;
  onToggle: () => void;
}) {
  const tip = useId();
  return (
    <span className="group relative">
      <button
        type="button"
        aria-label={`${chip.emoji} ${chip.count}`}
        aria-pressed={chip.mine}
        aria-disabled={canReact ? undefined : true}
        aria-describedby={tip}
        onClick={() => {
          if (canReact) onToggle();
        }}
        className={`small flex h-control-sm items-center gap-100 rounded-pill border px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${
          chip.mine ? "border-accent bg-accent/15" : "border-ink-muted bg-surface"
        } ${canReact ? "cursor-pointer" : "cursor-default"}`}
      >
        <span aria-hidden>{chip.emoji}</span>
        <span aria-hidden>{chip.count}</span>
      </button>
      {/* Who reacted: hidden until hover or focus, but always the chip's description. */}
      <span
        id={tip}
        role="tooltip"
        className="invisible small absolute bottom-full left-0 z-10 mb-100 w-max max-w-xs rounded-md bg-ink px-200 py-100 text-surface group-focus-within:visible group-hover:visible"
      >
        {whoReacted(chip.names)}
      </span>
    </span>
  );
}

/**
 * "Add reaction" in a message's actions: a small popover with the palette (a group of buttons).
 * Arrow keys and Tab move through it, Enter or click picks and closes, Esc closes and returns
 * focus to the button. Nothing for someone who can't post here.
 */
export function ReactionPicker({ messageId }: { messageId: string }) {
  const reactions = useReactions();
  const [open, setOpen] = useState(false);
  /** Opens upward near the bottom of the scrolling list, where a popover below would be clipped. */
  const [upward, setUpward] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    wrapper.current?.querySelector<HTMLButtonElement>("[data-emoji]")?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  if (!reactions?.canReact) return null;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault(); // so Esc doesn't also mark the channel read
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const items = [...(wrapper.current?.querySelectorAll<HTMLButtonElement>("[data-emoji]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  }

  return (
    <span ref={wrapper} className="relative flex">
      <button
        ref={trigger}
        type="button"
        aria-label="Add reaction"
        aria-haspopup="true"
        aria-expanded={open}
        onKeyDown={open ? onKeyDown : undefined}
        onClick={() => {
          const edge = trigger.current?.closest("section, aside")?.getBoundingClientRect().bottom;
          const below = trigger.current?.getBoundingClientRect().bottom ?? 0;
          setUpward(edge !== undefined && edge - below < 180);
          setOpen((value) => !value);
        }}
        className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <SmilePlus aria-hidden size={16} />
      </button>
      {open && (
        <div
          role="group"
          aria-label="Choose a reaction"
          className={`absolute right-0 max-tablet:right-auto max-tablet:left-0 z-20 grid w-max ${upward ? "bottom-full mb-100" : "top-full mt-100"} grid-cols-6 gap-050 rounded-md border border-ink-muted bg-surface p-100 shadow-modal`}
        >
          {REACTION_PALETTE.map((emoji) => (
            <button
              key={emoji}
              type="button"
              data-emoji
              aria-label={emoji}
              onKeyDown={onKeyDown}
              onClick={() => {
                reactions.toggle(messageId, emoji);
                setOpen(false);
                trigger.current?.focus();
              }}
              className="body flex size-control items-center justify-center rounded-md hover:bg-ink-muted/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <span aria-hidden>{emoji}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
