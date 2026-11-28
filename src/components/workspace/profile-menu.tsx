"use client";

import { X } from "lucide-react";
import { useId, useRef } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Avatar } from "@/components/channel/message-list";
import type { PresenceStatus } from "@/lib/contracts/realtime";
import { usePresence } from "@/lib/presence/provider";

const STATUSES: { value: PresenceStatus; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "away", label: "Away" },
];

/**
 * SCR-02 header: the user's avatar with presence, opening SCR-10 · Profile + presence (J-12
 * step 3, AC-24): avatar, display name, status (online / away) and "Sign out". A chosen away
 * holds until online is chosen; online hands back to the idle timer (ADR-0014). Name and avatar
 * editing aren't designed (handoff), and the status isn't stored, so there are no saving states.
 * Narrow: a full-screen sheet. `onChrome`: the button sits on the dark top bar, so its focus ring
 * uses the chrome colour.
 */
export function ProfileMenu({ onChrome = false }: { onChrome?: boolean }) {
  const presence = usePresence();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  if (!presence) return <SignOutButton />;
  const { viewer, chosen, choose } = presence;
  const look = presence.statusOf(viewer.id);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Profile and status, ${look === "none" ? "status unknown" : look}`}
        onClick={() => dialog.current?.showModal()}
        className={`rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 ${onChrome ? "focus-visible:outline-sidebar-focus" : "focus-visible:outline-focus"}`}
      >
        <span aria-hidden className="flex">
          <Avatar name={viewer.displayName} color={viewer.avatarColor} userId={viewer.id} />
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        className="m-0 h-full max-h-none w-full max-w-none bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-auto tablet:max-w-sm tablet:rounded-lg tablet:shadow-modal"
      >
        <div className="flex flex-col gap-400">
          <div className="flex items-center justify-between gap-200">
            <h2 id={`${id}-title`} className="title">
              Profile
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

          <div className="flex items-center gap-300">
            <Avatar name={viewer.displayName} color={viewer.avatarColor} userId={viewer.id} />
            <p className="body-strong truncate">{viewer.displayName}</p>
          </div>

          {/* handoff: segmented control, built as a radio group so it reads as one choice. */}
          <fieldset className="flex flex-col gap-200">
            <legend className="small mb-200 text-ink-muted">Status</legend>
            <div className="flex w-fit rounded-md border border-ink-muted p-050">
              {STATUSES.map((status) => (
                <label
                  key={status.value}
                  className="relative cursor-pointer rounded-sm px-300 py-100 body text-ink has-[:checked]:bg-accent has-[:checked]:text-on-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus"
                >
                  <input
                    type="radio"
                    name={`${id}-status`}
                    value={status.value}
                    checked={chosen === status.value}
                    onChange={() => choose(status.value)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  {status.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <SignOutButton />
          </div>
        </div>
      </dialog>
    </>
  );
}
