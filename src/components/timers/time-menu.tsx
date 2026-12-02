"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { checkTimerTime } from "@/lib/contracts/timers";
import { defaultLocalInput, describeTime, fromLocalInput, type Preset } from "@/lib/timers/presets";

// AC-93, AC-94 · a menu button with preset times and "Custom time…" (docs/screens.md SCR-04, SCR-21).
// WAI-ARIA menu button: Enter, Space or ↓ opens it on the first item; ↑/↓ move, Home/End jump, Esc
// closes and returns focus. "Custom time…" turns the popover into a small form with a date and a
// time field, read in the person's zone (AC-59).

const ITEM =
  "flex w-full items-center justify-between gap-300 rounded-sm px-200 py-100 text-left body text-ink hover:bg-sidebar-hover focus-visible:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-focus";
const FIELD =
  "body h-control rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const PRIMARY =
  "h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const SECONDARY =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

export interface TimeMenuProps {
  /** The trigger's accessible name ("Schedule message", "Remind me about this message"). */
  label: string;
  /** What the trigger shows (an icon); the label is its name. */
  children: ReactNode;
  triggerClassName: string;
  /** The menu's heading ("Schedule message", "Remind me"). */
  heading: string;
  /** The presets, worked out when the menu opens. */
  presets: (now: Date, zone: string) => Preset[];
  zone: string;
  /** The custom form's button ("Schedule", "Set reminder", "Reschedule"). */
  submitLabel: string;
  /** Does the thing; resolves to an error to show, or null when done. */
  onPick: (at: Date) => Promise<string | null>;
  disabled?: boolean;
  /** Why it's disabled, as the trigger's description. */
  disabledReason?: string;
  /** Opens upward (the composer is at the bottom of the screen). */
  upward?: boolean;
}

export function TimeMenu(props: TimeMenuProps) {
  const { label, heading, presets, zone, submitLabel, onPick, disabled, upward } = props;
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [items, setItems] = useState<Preset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const wrapper = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const headingId = useId();
  const reasonId = useId();
  const dateId = useId();
  const timeId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Keys anywhere in the open menu (trigger, items, the custom form), as one native listener.
  const keyHandler = useRef<(event: globalThis.KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandler.current = onMenuKeyDown;
  });
  useEffect(() => {
    const element = wrapper.current;
    if (!open || !element) return;
    const listener = (event: globalThis.KeyboardEvent) => keyHandler.current(event);
    element.addEventListener("keydown", listener);
    return () => element.removeEventListener("keydown", listener);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const target = custom
      ? wrapper.current?.querySelector<HTMLInputElement>("input")
      : wrapper.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    target?.focus();
  }, [open, custom]);

  function show() {
    const now = new Date();
    setItems(presets(now, zone));
    const start = defaultLocalInput(now, zone);
    setDate(start.date);
    setTime(start.time);
    setCustom(false);
    setError(null);
    setOpen(true);
  }

  function close(refocus = true) {
    setOpen(false);
    setCustom(false);
    if (refocus) trigger.current?.focus();
  }

  async function pick(at: Date) {
    const problem = checkTimerTime(at, Date.now());
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onPick(at);
    setBusy(false);
    if (failure) setError(failure);
    else close();
  }

  function onMenuKeyDown(event: globalThis.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault(); // so Esc doesn't also mark the conversation read
      event.stopPropagation();
      close();
      return;
    }
    if (custom) return;
    const all = [
      ...(wrapper.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (event.key === "ArrowDown") next = (at + 1) % all.length;
    else if (event.key === "ArrowUp") next = (at - 1 + all.length) % all.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = all.length - 1;
    else if (event.key === "Tab") close(false);
    if (next >= 0) {
      event.preventDefault();
      all[next]?.focus();
    }
  }

  const customAt = fromLocalInput(date, time, zone);

  return (
    <span ref={wrapper} className="relative flex">
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-describedby={disabled && props.disabledReason ? reasonId : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (!open && event.key === "ArrowDown") {
            event.preventDefault();
            show();
          }
        }}
        className={props.triggerClassName}
      >
        {props.children}
      </button>
      {disabled && props.disabledReason && (
        <span id={reasonId} hidden>
          {props.disabledReason}
        </span>
      )}
      {open && (
        <div
          id={menuId}
          className={`absolute right-0 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-ink-muted bg-surface p-200 shadow-modal ${
            upward ? "bottom-full mb-100" : "top-full mt-100"
          }`}
        >
          <p id={headingId} className="small px-200 pb-100 text-ink-muted">
            {heading} · {zone}
          </p>
          {!custom ? (
            <div role="menu" aria-labelledby={headingId} className="flex flex-col">
              {items.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void pick(preset.at)}
                  className={ITEM}
                >
                  <span>{preset.label}</span>
                  <span className="small text-ink-muted" suppressHydrationWarning>
                    {describeTime(preset.at, zone)}
                  </span>
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => setCustom(true)}
                className={ITEM}
              >
                Custom time…
              </button>
            </div>
          ) : (
            <form
              aria-labelledby={headingId}
              className="flex flex-col gap-200 px-200"
              onSubmit={(event) => {
                event.preventDefault();
                if (!customAt) setError("Choose a date and time.");
                else void pick(customAt);
              }}
            >
              <label htmlFor={dateId} className="small text-ink">
                Date
              </label>
              <input
                id={dateId}
                type="date"
                required
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={FIELD}
              />
              <label htmlFor={timeId} className="small text-ink">
                Time
              </label>
              <input
                id={timeId}
                type="time"
                required
                value={time}
                onChange={(event) => setTime(event.target.value)}
                className={FIELD}
              />
              {customAt && (
                <p className="small text-ink-muted" suppressHydrationWarning>
                  {describeTime(customAt, zone)}
                </p>
              )}
              <div className="flex justify-end gap-200">
                <button type="button" className={SECONDARY} onClick={() => setCustom(false)}>
                  Back
                </button>
                <button type="submit" className={PRIMARY} disabled={busy}>
                  {submitLabel}
                </button>
              </div>
            </form>
          )}
          {error && (
            <p role="alert" className="small px-200 pt-100 text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </span>
  );
}
