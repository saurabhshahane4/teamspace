"use client";

import { Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useReturnTo } from "@/lib/navigation/provider";
import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "@/components/channel/message-list";
import { ProfileAvatar, ProfileButton } from "@/components/profile/profile-card";
import { StatusMark } from "@/components/profile/status-mark";
import { ChannelView, type DmParticipant } from "@/lib/contracts/channels";
import { MAX_DM_PEOPLE } from "@/lib/contracts/direct-messages";
import type { ErrorBody } from "@/lib/contracts/errors";
import { PeoplePicker } from "./people-picker";

const BUTTON =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const PRIMARY =
  "flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";

/**
 * SCR-09 · the participants dialog of a direct message (AC-43). Everyone in it is listed; in a
 * group any participant may "Add people" (up to 8 in all; newcomers see earlier messages, Q-S9-7)
 * or "Leave conversation" (it stays for the others). A one-to-one has neither. Every change goes
 * through the API; the others' views follow `participants.changed`.
 */
export function DmParticipantsDialog({
  workspaceId,
  view,
  viewerId,
  open,
  onClose,
  onViewChange,
}: {
  workspaceId: string;
  view: ChannelView;
  viewerId: string;
  open: boolean;
  onClose: () => void;
  onViewChange: (view: ChannelView) => void;
}) {
  const router = useRouter();
  const returnTo = useReturnTo(workspaceId);
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<DmParticipant[]>([]);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const people = view.participants ?? [];
  const isGroup = view.kind === "group_dm";
  const room = MAX_DM_PEOPLE - people.length;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  function reset() {
    setAdding(false);
    setChosen([]);
    setConfirmLeave(false);
    setError(null);
  }

  async function add() {
    if (chosen.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/channels/${view.id}/participants`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userIds: chosen.map((p) => p.id) }),
      });
      if (response.ok) {
        onViewChange(ChannelView.parse(await response.json()));
        setAdding(false);
        setChosen([]);
        router.refresh();
        return;
      }
      const body = await (response.json() as Promise<ErrorBody>).catch(() => null);
      setError(
        body?.error.code === "limit_reached"
          ? `A conversation can have up to ${MAX_DM_PEOPLE} people.`
          : response.status === 404
            ? "You can't message that person."
            : "Couldn't add them. Try again.",
      );
    } catch {
      setError("Couldn't add them. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/channels/${view.id}/leave`, { method: "POST" });
      if (response.ok) {
        reset();
        onClose();
        // AC-10: straight to the next channel (or the empty state after the last one), never
        // through /w/:id's redirect, which blanks the screen until the channel arrives.
        returnTo.leave(view.id);
        router.refresh();
        return;
      }
      setError("Couldn't leave the conversation. Try again.");
    } catch {
      setError("Couldn't leave the conversation. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={() => {
        reset();
        onClose();
      }}
      className="m-0 h-full max-h-none w-full max-w-none bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-fit tablet:max-h-[80dvh] tablet:max-w-md tablet:rounded-lg tablet:shadow-modal"
    >
      <div className="flex flex-col gap-400">
        <div className="flex items-center justify-between gap-200">
          <h2 id={`${id}-title`} className="title">
            Participants
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
            className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <X aria-hidden size={16} />
          </button>
        </div>

        <ul aria-label="People" className="flex flex-col gap-200">
          {people.map((person) => (
            <li key={person.id} className="flex items-center gap-200">
              <ProfileAvatar userId={person.id} name={person.displayName}>
                <Avatar name={person.displayName} color={person.avatarColor} userId={person.id} />
              </ProfileAvatar>
              <ProfileButton userId={person.id} name={person.displayName} className="body" />
              <StatusMark userId={person.id} />
              {person.id === viewerId && <span className="small text-ink-muted">You</span>}
              {person.role === "guest" && (
                <span className="small rounded-sm border border-ink-muted px-100 text-ink-muted">
                  Guest
                </span>
              )}
            </li>
          ))}
        </ul>

        {isGroup && (
          <>
            {adding ? (
              <div className="flex flex-col gap-300">
                {open && (
                  <PeoplePicker
                    workspaceId={workspaceId}
                    selected={chosen}
                    onChange={(next) => {
                      setChosen(next);
                      setError(null);
                    }}
                    max={Math.max(room, 0)}
                    excludeIds={people.map((p) => p.id)}
                  />
                )}
                <p className="small text-ink-muted">
                  They&apos;ll see earlier messages. {people.length + chosen.length} of{" "}
                  {MAX_DM_PEOPLE}.
                </p>
                <div className="flex justify-end gap-200">
                  <button
                    type="button"
                    className={BUTTON}
                    onClick={() => {
                      setAdding(false);
                      setChosen([]);
                      setError(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className={PRIMARY}
                    disabled={chosen.length === 0 || busy}
                    onClick={() => void add()}
                  >
                    {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
                    Add
                  </button>
                </div>
              </div>
            ) : room > 0 ? (
              <div>
                <button type="button" className={BUTTON} onClick={() => setAdding(true)}>
                  Add people
                </button>
              </div>
            ) : (
              <p className="body text-ink-muted">
                A conversation can have up to {MAX_DM_PEOPLE} people.
              </p>
            )}

            {confirmLeave ? (
              <div className="flex flex-col gap-200 rounded-md border border-danger p-300">
                <p className="body">
                  Leave this conversation? You won&apos;t see new messages. Others keep the
                  conversation.
                </p>
                <div className="flex gap-200">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void leave()}
                    className="flex h-control items-center gap-100 rounded-md bg-danger px-300 body-strong text-on-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
                  >
                    {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
                    Leave
                  </button>
                  <button type="button" className={BUTTON} onClick={() => setConfirmLeave(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(true)}
                  className="h-control rounded-md border border-danger px-300 body-strong text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  Leave conversation
                </button>
              </div>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="small text-danger">
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}
