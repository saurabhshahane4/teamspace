"use client";

import { useEffect, useId, useRef, useState } from "react";
import { checkTimerTime } from "@/lib/contracts/timers";
import type { ErrorBody } from "@/lib/contracts/errors";
import {
  defaultLocalInput,
  describeTime,
  fromLocalInput,
  reminderPresets,
  type Preset,
} from "@/lib/timers/presets";
import { useViewerTimeZone } from "@/lib/timers/zone";
import { useToast } from "@/components/toast/toast-provider";

// AC-94 · "Remind me about this" (docs/screens.md SCR-04 "Remind me"). The More menu (AC-80,
// `MESSAGE_MENU_ITEMS`) has the item; choosing it opens this dialog with the presets and a custom
// time, in the person's zone. Shown to anyone who can read the message (PRD §2.2); the server
// checks again. A native modal `dialog`: focus moves in, Esc closes, and focus goes back to the
// More button.

const OPTION =
  "flex w-full items-center justify-between gap-300 rounded-md px-200 py-100 text-left body text-ink hover:bg-sidebar-hover focus-visible:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50";
const FIELD =
  "body h-control rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const PRIMARY =
  "h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const SECONDARY =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/** The clock, read when a time is picked (an event, never during render). */
const currentTime = () => Date.now();

/** What a refused reminder says (docs/api.md §2 codes). */
export function reminderError(code: string | undefined): string {
  switch (code) {
    case "message_not_found":
      return "You can't set a reminder on this message.";
    case "limit_reached":
      return "You can have up to 100 reminders. Cancel one first.";
    case "validation_failed":
      return "Choose a time in the future, within 120 days.";
    default:
      return "Couldn't set the reminder. Try again.";
  }
}

/** Sets the reminder through `POST /api/reminders`: its id (null if unknown), or an error to show. */
async function setReminder(
  messageId: string,
  at: Date,
): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/reminders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId, remindAt: at.toISOString() }),
    });
    if (response.ok) {
      const body = (await response.json().catch(() => null)) as { id?: string } | null;
      return { ok: true, id: body?.id ?? null };
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    return { ok: false, error: reminderError(body?.error.code) };
  } catch {
    return { ok: false, error: "Couldn't set the reminder. Try again." };
  }
}

/**
 * The dialog while `open`. Once set, the "Reminder set for …" toast (AC-100) says so, politely, and
 * offers Undo.
 */
export function RemindMe({
  messageId,
  open,
  onClose,
}: {
  messageId: string;
  open: boolean;
  onClose: () => void;
}) {
  const zone = useViewerTimeZone();
  const toast = useToast();
  if (!open) return null;
  return (
    <>
      {open && (
        <RemindDialog
          zone={zone}
          onClose={onClose}
          onPick={async (at) => {
            const result = await setReminder(messageId, at);
            if (!result.ok) return result.error;
            // AC-100: "Reminder set for …", with Undo (DELETE /api/reminders/:id).
            const id = result.id;
            toast.show({
              id: `reminder:${messageId}`,
              message: `Reminder set for ${describeTime(at, zone)}`,
              action: id
                ? {
                    label: "Undo",
                    run: () =>
                      void fetch(`/api/reminders/${id}`, { method: "DELETE" })
                        .then((response) => {
                          if (!response.ok) throw new Error(String(response.status));
                        })
                        .catch(() =>
                          toast.show({
                            id: `reminder:${messageId}`,
                            message: "Couldn't cancel the reminder. Try again.",
                            tone: "error",
                          }),
                        ),
                  }
                : undefined,
            });
            return null;
          }}
        />
      )}
    </>
  );
}

function RemindDialog({
  zone,
  onClose,
  onPick,
}: {
  zone: string;
  onClose: () => void;
  onPick: (at: Date) => Promise<string | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [presets] = useState<Preset[]>(() => reminderPresets(new Date(), zone));
  const [start] = useState(() => defaultLocalInput(new Date(), zone));
  const [custom, setCustom] = useState(false);
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const dateId = useId();
  const timeId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (custom) dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [custom]);

  async function pick(at: Date | null) {
    const problem = at ? checkTimerTime(at, currentTime()) : "Choose a date and time.";
    if (problem || !at) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onPick(at);
    setBusy(false);
    if (failure) setError(failure);
    else onClose();
  }

  const customAt = fromLocalInput(date, time, zone);

  return (
    <dialog
      data-sheet="bottom"
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault(); // Esc: close through React, so the row's state follows
        onClose();
      }}
      className="m-auto w-80 max-w-[calc(100vw-2rem)] rounded-md border border-ink-muted bg-surface p-300 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <h2 id={titleId} className="body-strong">
        Remind me about this message
      </h2>
      <p className="small mb-200 text-ink-muted">Times are in {zone}.</p>
      {!custom ? (
        <ul aria-label="When" className="flex flex-col">
          {presets.map((preset) => (
            <li key={preset.id}>
              <button
                type="button"
                className={OPTION}
                disabled={busy}
                onClick={() => void pick(preset.at)}
              >
                <span>{preset.label}</span>
                <span className="small text-ink-muted">{describeTime(preset.at, zone)}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className={OPTION} onClick={() => setCustom(true)}>
              Custom time…
            </button>
          </li>
        </ul>
      ) : (
        <form
          className="flex flex-col gap-200"
          onSubmit={(event) => {
            event.preventDefault();
            void pick(customAt);
          }}
        >
          <label htmlFor={dateId} className="small">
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
          <label htmlFor={timeId} className="small">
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
          {customAt && <p className="small text-ink-muted">{describeTime(customAt, zone)}</p>}
          <div className="flex justify-end gap-200">
            <button type="button" className={SECONDARY} onClick={() => setCustom(false)}>
              Back
            </button>
            <button type="submit" className={PRIMARY} disabled={busy}>
              Set reminder
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="small pt-100 text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end pt-200">
        <button type="button" className={SECONDARY} onClick={onClose}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
