"use client";

import { Loader2, Smile } from "lucide-react";
import { useId, useState } from "react";
import { MAX_STATUS_TEXT } from "@/lib/contracts/profile";
import { usePresence } from "@/lib/presence/provider";
import {
  CLEAR_CHOICES,
  clearAtFor,
  describeClear,
  STATUS_EMOJI,
  type ClearChoice,
} from "@/lib/profile/status";

const SECONDARY =
  "h-control rounded-md border border-ink-muted px-300 body text-ink aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const ACTION =
  "flex h-control items-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const PRIMARY =
  "flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * SCR-10 · custom status (AC-58; docs/plans/slice-13.md Q-S13-1, Q-S13-2): an emoji from a palette,
 * up to 100 characters, and when it clears (don't clear, 30 minutes, 1 hour, today, this week; the
 * browser works the time out). Saved through `PUT /api/me/status`, cleared through `DELETE`.
 */
export function StatusPicker() {
  const presence = usePresence();
  const id = useId();
  const [emoji, setEmoji] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<ClearChoice>("today");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!presence) return null;
  const own = presence.ownStatus;

  async function run(change: () => Promise<boolean>, after?: () => void) {
    setBusy(true);
    setFailed(false);
    const ok = await change();
    setBusy(false);
    if (ok) after?.();
    else setFailed(true);
  }

  return (
    <fieldset className="flex flex-col gap-200" disabled={busy}>
      <legend className="small mb-200 text-ink-muted">Status message</legend>
      <div className="flex items-center gap-200">
        <button
          type="button"
          aria-label="Choose emoji"
          aria-expanded={picking}
          onClick={() => setPicking((open) => !open)}
          className="flex size-control shrink-0 items-center justify-center rounded-md border border-ink-muted body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          {emoji ? <span aria-hidden>{emoji}</span> : <Smile aria-hidden size={16} />}
          {emoji && <span className="sr-only">Chosen: {emoji}</span>}
        </button>
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-text`} className="sr-only">
            What&apos;s your status?
          </label>
          <input
            id={`${id}-text`}
            value={text}
            maxLength={MAX_STATUS_TEXT}
            placeholder="What's your status?"
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
            className="h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          />
        </div>
      </div>
      {text.length >= 80 && (
        <p className="small text-ink-muted" aria-live="polite">
          {text.length} of {MAX_STATUS_TEXT}
        </p>
      )}
      {picking && (
        <div role="group" aria-label="Choose an emoji" className="flex flex-wrap gap-100">
          {STATUS_EMOJI.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={emoji === candidate}
              onClick={() => {
                setEmoji(candidate);
                setPicking(false);
              }}
              className="flex size-control items-center justify-center rounded-md border border-ink-muted body aria-pressed:border-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              {candidate}
            </button>
          ))}
        </div>
      )}
      <div role="group" aria-label="Clear after" className="flex flex-wrap gap-200">
        {CLEAR_CHOICES.map((candidate) => (
          <button
            key={candidate.value}
            type="button"
            aria-pressed={choice === candidate.value}
            onClick={() => setChoice(candidate.value)}
            className={SECONDARY}
          >
            {candidate.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-200">
        <button
          type="button"
          className={PRIMARY}
          disabled={!emoji}
          onClick={() =>
            void run(() => {
              const now = new Date();
              return presence.setStatus({
                emoji: emoji!,
                text: text.trim(),
                clearAt: clearAtFor(choice, now)?.toISOString() ?? null,
              });
            })
          }
        >
          {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
          Save status
        </button>
        {own && (
          <button
            type="button"
            className={ACTION}
            onClick={() =>
              void run(
                () => presence.clearStatus(),
                () => {
                  setEmoji(null);
                  setText("");
                },
              )
            }
          >
            Clear status
          </button>
        )}
      </div>
      {own && (
        <p data-status-summary role="status" className="body">
          Your status: <span aria-hidden>{own.emoji}</span>
          {own.text ? ` ${own.text}` : ""},{" "}
          {describeClear(own.clearAt ? new Date(own.clearAt) : null, new Date())}
        </p>
      )}
      {failed && (
        <p role="alert" className="small text-danger">
          Couldn&apos;t change your status. Try again.
        </p>
      )}
    </fieldset>
  );
}
