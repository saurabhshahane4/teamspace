"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MAX_SECTION_NAME, MAX_SECTIONS, SectionName } from "@/lib/contracts/sidebar";
import type { SidebarWriteResult } from "@/lib/sidebar/store";

const input =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const primary =
  "h-control rounded-md bg-accent px-300 body-strong text-on-accent disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const secondary =
  "h-control rounded-md border border-ink-muted px-300 body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const danger =
  "h-control rounded-md bg-danger px-300 body-strong text-on-danger disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/** The message for a refused name or create (AC-85), or null for an unknown failure. */
export function sectionError(result: SidebarWriteResult): string | null {
  if (result.ok) return null;
  switch (result.code) {
    case "section_name_taken":
      return "You already have a section with that name.";
    case "limit_reached":
      return `You can have up to ${MAX_SECTIONS} sections.`;
    case "validation_failed":
      return `Use 1 to ${MAX_SECTION_NAME} characters.`;
    default:
      return null;
  }
}

function useModal(open: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return dialog;
}

/**
 * SCR-02 "New section" and "Rename section" (AC-85): a small modal with the name. The name is
 * checked as the API checks it (1 to 40 characters after trimming); a taken name or the cap of 20
 * shows inline next to it. `submit` returns the API's answer.
 */
export function SectionNameDialog({
  open,
  title,
  action,
  initialName = "",
  submit,
  onClose,
}: {
  open: boolean;
  title: string;
  /** The submit button's text: "Create" or "Save". */
  action: string;
  initialName?: string;
  submit: (name: string) => Promise<SidebarWriteResult>;
  onClose: () => void;
}) {
  const dialog = useModal(open);
  const id = useId();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The parent mounts the dialog afresh (a new `key`) each time it opens, so the state starts over.

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const parsed = SectionName.safeParse(name);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? `Use 1 to ${MAX_SECTION_NAME} characters.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await submit(parsed.data);
    setSubmitting(false);
    if (result.ok) onClose();
    else setError(sectionError(result) ?? "Couldn't save the section. Try again.");
  }

  return (
    <dialog
      data-sheet="bottom"
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="m-auto h-fit w-full max-w-sm rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <form className="flex flex-col gap-400" onSubmit={onSubmit} noValidate aria-busy={submitting}>
        <h2 id={`${id}-title`} className="title">
          {title}
        </h2>
        <div className="flex flex-col gap-100">
          <label htmlFor={`${id}-name`} className="body-strong">
            Section name
          </label>
          <input
            id={`${id}-name`}
            className={input}
            value={name}
            maxLength={MAX_SECTION_NAME + 20}
            autoComplete="off"
            readOnly={submitting}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="small text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-200">
          <button type="button" className={secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={primary} disabled={submitting || !name.trim()}>
            {action}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** "Delete section": its conversations go back to Channels and Direct messages (AC-85). */
export function DeleteSectionDialog({
  open,
  name,
  confirm,
  onClose,
}: {
  open: boolean;
  name: string;
  confirm: () => Promise<SidebarWriteResult>;
  onClose: () => void;
}) {
  const dialog = useModal(open);
  const id = useId();
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  return (
    <dialog
      data-sheet="bottom"
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={onClose}
      className="m-auto h-fit w-full max-w-sm rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-400">
        <h2 id={`${id}-title`} className="title">
          Delete {name}?
        </h2>
        <p id={`${id}-text`} className="body">
          Its conversations go back to Channels and Direct messages. Nobody else is affected.
        </p>
        {failed && (
          <p role="alert" className="small text-danger">
            Couldn&apos;t delete the section. Try again.
          </p>
        )}
        <div className="flex justify-end gap-200">
          <button type="button" className={secondary} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={danger}
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              setFailed(false);
              const result = await confirm();
              setSubmitting(false);
              if (result.ok) onClose();
              else setFailed(true);
            }}
          >
            Delete
          </button>
        </div>
      </div>
    </dialog>
  );
}
