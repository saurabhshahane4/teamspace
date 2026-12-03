"use client";

import { Loader2, SquarePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { DmParticipant } from "@/lib/contracts/channels";
import { MAX_DM_PEOPLE } from "@/lib/contracts/direct-messages";
import { PeoplePicker } from "./people-picker";

/**
 * SCR-02 · the "New message" button beside the sidebar's "Direct messages" heading, and SCR-09's
 * dialog (AC-42, AC-43, AC-44). Everyone, guests included, may open it: what they may do is in
 * what the picker offers and in the server's answer.
 */
const VARIANTS = {
  // Beside the sidebar's "Direct messages" heading.
  icon: "flex size-control items-center justify-center rounded-sm text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus",
  // AC-111: the phone Home tab's floating button, above the tab bar (phones only).
  fab: "absolute right-400 bottom-400 z-10 flex size-[56px] items-center justify-center rounded-xl bg-accent text-on-accent shadow-modal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus tablet:hidden",
  // AC-113: beside the DMs tab's heading.
  header:
    "flex size-touch shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
} as const;

export function NewMessageButton({
  workspaceId,
  variant = "icon",
}: {
  workspaceId: string;
  variant?: keyof typeof VARIANTS;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="New message"
        aria-haspopup="dialog"
        data-new-message={variant}
        onClick={() => setOpen(true)}
        className={VARIANTS[variant]}
      >
        <SquarePen aria-hidden size={variant === "icon" ? 16 : 22} />
      </button>
      <NewMessageDialog workspaceId={workspaceId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * A modal; a full-screen sheet below `tablet`. One person is a one-to-one ("Message"), 2 to 7 a
 * group ("Start group"). On success the conversation opens: the existing one-to-one when there is
 * one (200), a new one otherwise (201). The sidebar re-reads its list.
 */
export function NewMessageDialog({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<DmParticipant[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (chosen.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/dms`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userIds: chosen.map((p) => p.id) }),
      });
      if (response.ok) {
        const conversation = (await response.json()) as { id: string };
        setChosen([]);
        onClose();
        router.push(`/w/${workspaceId}/c/${conversation.id}`);
        router.refresh();
        return;
      }
      setError(
        response.status === 404
          ? "You can't message that person."
          : "Couldn't start the conversation. Try again.",
      );
    } catch {
      setError("Couldn't start the conversation. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={() => {
        if (!busy) {
          setChosen([]);
          setError(null);
        }
        onClose();
      }}
      className="m-0 h-full max-h-none w-full max-w-none bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-fit tablet:max-h-[90dvh] tablet:max-w-md tablet:rounded-lg tablet:shadow-modal"
    >
      <form className="flex flex-col gap-400" onSubmit={onSubmit} noValidate aria-busy={busy}>
        <h2 id={`${id}-title`} className="title">
          New message
        </h2>
        {open && (
          <PeoplePicker
            workspaceId={workspaceId}
            selected={chosen}
            onChange={(next) => {
              setChosen(next);
              setError(null);
            }}
            max={MAX_DM_PEOPLE - 1}
          />
        )}
        <p className="small text-ink-muted">
          Choose one person, or up to {MAX_DM_PEOPLE - 1} for a group conversation.
        </p>
        {error && (
          <p role="alert" className="small text-danger">
            {error}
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
            disabled={chosen.length === 0 || busy}
            className="flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
          >
            {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
            {chosen.length > 1 ? "Start group" : "Message"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
