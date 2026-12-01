"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CHANNEL_NAME_RULE, type ChannelVisibility } from "@/lib/contracts/channels";
import { ERRORS, type ErrorBody } from "@/lib/contracts/errors";

const input =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

const VISIBILITY: { value: ChannelVisibility; label: string; hint: string }[] = [
  { value: "public", label: "Public", hint: "Anyone in the workspace can find and join it." },
  { value: "private", label: "Private", hint: "Only people who are added can see it." },
];

interface CreateChannelDialogProps {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}

/**
 * SCR-07 · Create channel (AC-05, AC-35). A modal; full-screen sheet below `tablet`. "Create" is
 * disabled until named; 409 and 400 show inline next to the name; a network error keeps the
 * values. On success the new channel opens and the sidebar re-reads its list.
 */
export function CreateChannelDialog({ workspaceId, open, onClose }: CreateChannelDialogProps) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [visibility, setVisibility] = useState<ChannelVisibility>("public");
  const [submitting, setSubmitting] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  function reset() {
    setName("");
    setTopic("");
    setVisibility("public");
    setNameError(null);
    setFormError(null);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    setNameError(null);
    setFormError(null);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/channels`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, visibility, ...(topic.trim() ? { topic } : {}) }),
      });
      if (response.ok) {
        const channel = (await response.json()) as { id: string };
        reset();
        onClose();
        router.push(`/w/${workspaceId}/c/${channel.id}`);
        router.refresh();
        return;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      const code = error?.error.code;
      if (code === "channel_name_taken") setNameError("A channel with this name exists");
      else if (code === "validation_failed" && error?.error.fields?.topic)
        setFormError("Topics can be up to 250 characters.");
      else if (code === "validation_failed") setNameError(CHANNEL_NAME_RULE);
      else if (code === "limit_reached") setFormError(ERRORS.limit_reached.message);
      else setFormError("Couldn't create the channel. Try again.");
    } catch {
      setFormError("Couldn't create the channel. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={() => {
        if (!submitting) reset();
        onClose();
      }}
      className="m-0 h-full max-h-none w-full max-w-none bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-fit tablet:max-h-[90dvh] tablet:max-w-md tablet:rounded-lg tablet:shadow-modal"
    >
      <form className="flex flex-col gap-400" onSubmit={onSubmit} noValidate aria-busy={submitting}>
        <h2 id={`${id}-title`} className="title">
          Create a channel
        </h2>
        <div className="flex flex-col gap-100">
          <label htmlFor={`${id}-name`} className="body-strong">
            Name
          </label>
          <input
            id={`${id}-name`}
            className={input}
            value={name}
            maxLength={80}
            autoComplete="off"
            readOnly={submitting}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${id}-name-error` : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
          />
          {nameError && (
            <p id={`${id}-name-error`} role="alert" className="small text-danger">
              {nameError}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-100">
          <label htmlFor={`${id}-topic`} className="body-strong">
            Topic (optional)
          </label>
          <input
            id={`${id}-topic`}
            className={input}
            value={topic}
            maxLength={250}
            autoComplete="off"
            readOnly={submitting}
            onChange={(e) => setTopic(e.target.value)}
          />
        </div>
        <fieldset className="flex flex-col gap-200">
          <legend className="body-strong mb-100">Visibility</legend>
          {VISIBILITY.map((option) => (
            <div key={option.value} className="flex items-start gap-200">
              <input
                id={`${id}-${option.value}`}
                type="radio"
                name={`${id}-visibility`}
                value={option.value}
                checked={visibility === option.value}
                disabled={submitting}
                aria-describedby={`${id}-${option.value}-hint`}
                onChange={() => setVisibility(option.value)}
                className="mt-050 accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              />
              <div className="flex flex-col">
                <label htmlFor={`${id}-${option.value}`} className="body-strong">
                  {option.label}
                </label>
                <span id={`${id}-${option.value}-hint`} className="small text-ink-muted">
                  {option.hint}
                </span>
              </div>
            </div>
          ))}
        </fieldset>
        {formError && (
          <p role="alert" className="small text-danger">
            {formError}
          </p>
        )}
        <div className="flex justify-end gap-200">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
          >
            {submitting && <Loader2 aria-hidden size={16} className="animate-spin" />}
            Create
          </button>
        </div>
      </form>
    </dialog>
  );
}
