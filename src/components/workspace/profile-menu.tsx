"use client";

import { Settings, X } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Avatar } from "@/components/channel/message-list";
import { AboutYou } from "@/components/profile/about-you";
import { StatusMark } from "@/components/profile/status-mark";
import { StatusPicker } from "@/components/profile/status-picker";
import type { PresenceStatus } from "@/lib/contracts/realtime";
import { NotificationSwitch } from "@/components/notifications/notification-controls";
import {
  describeEnd,
  DND_CHOICES,
  dndUntil,
  type DndChoiceValue,
} from "@/lib/notifications/tomorrow";
import { usePresence } from "@/lib/presence/provider";
import { useShortcuts } from "@/lib/shortcuts/provider";

const STATUSES: { value: PresenceStatus; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "away", label: "Away" },
];

/**
 * SCR-02 header: the user's avatar with presence, opening SCR-10 · Profile + presence (J-12
 * step 3, AC-24): avatar, display name, status (online / away) and "Sign out". A chosen away
 * holds until online is chosen; online hands back to the idle timer (ADR-0014). Name and avatar
 * editing moved to Settings (SCR-15, Slice 14), which this dialog links to.
 * Narrow: a full-screen sheet.
 *
 * AC-82 (Slice 16): from `tablet` up the avatar lives in the frame's top bar; AC-103 (Slice 21):
 * below `tablet` it lives in the narrow app bar (SCR-22). Each bar is hidden at the other's widths,
 * so one avatar shows at a time. Both sit on the chrome backdrop.
 */
export function ProfileMenu({ placement }: { placement: "top-bar" | "app-bar" | "home" }) {
  const presence = usePresence();
  const shortcuts = useShortcuts();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  if (!presence) return <SignOutButton />;
  const { viewer } = presence;
  const look = presence.statusOf(viewer.id);

  return (
    <div className="contents" data-profile-menu={placement}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Profile and status, ${look === "none" ? "status unknown" : look}`}
        onClick={() => dialog.current?.showModal()}
        className="flex items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
      >
        <span aria-hidden className="flex">
          <Avatar name={viewer.displayName} color={viewer.avatarColor} userId={viewer.id} />
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        className="m-0 h-full max-h-none w-full max-w-none overflow-y-auto bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-fit tablet:max-h-[90vh] tablet:max-w-sm tablet:rounded-lg tablet:shadow-modal"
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
            <StatusMark userId={viewer.id} />
          </div>

          <ProfileControls />

          {/* AC-65 (SCR-10): name, avatar and every preference live in Settings. */}
          {shortcuts && (
            <Link
              href={`/w/${shortcuts.workspaceId}/settings`}
              onClick={() => dialog.current?.close()}
              className="flex h-control w-fit items-center gap-200 rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <Settings aria-hidden size={16} />
              Settings
            </Link>
          )}

          <div>
            <SignOutButton />
          </div>
        </div>
      </dialog>
    </div>
  );
}

/**
 * SCR-10's status controls, shared by the profile menu and the phone's You tab (AC-115, TL-6): the
 * custom status and what others see (AC-58, AC-59), online or away (AC-24), do not disturb (AC-54)
 * and browser notifications (AC-52).
 */
export function ProfileControls() {
  const presence = usePresence();
  const id = useId();
  // AC-54: which choice was made in this dialog (an end already in force is matched below).
  const [picked, setPicked] = useState<DndChoiceValue | null>(null);
  const [dndBusy, setDndBusy] = useState(false);
  const [dndFailed, setDndFailed] = useState(false);
  if (!presence) return null;
  const { viewer, chosen, choose, ownDnd } = presence;

  async function changeDnd(change: () => Promise<boolean>, next: DndChoiceValue | null) {
    setDndBusy(true);
    setDndFailed(false);
    const ok = await change();
    setDndBusy(false);
    if (ok) setPicked(next);
    else setDndFailed(true);
  }
  const chooseDnd = (value: DndChoiceValue) =>
    changeDnd(
      () =>
        presence.setDnd(value === "indefinite" ? null : dndUntil(value, new Date()).toISOString()),
      value,
    );
  const activeChoice: DndChoiceValue | null = !ownDnd
    ? null
    : ownDnd.until === null
      ? "indefinite"
      : (picked ?? inferChoice(ownDnd.until));

  return (
    <>
      {/* AC-58, AC-59 (Slice 13): the custom status and the title and time zone others see. */}
      <StatusPicker />
      <AboutYou userId={viewer.id} />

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

      {/* AC-54 (SCR-10, Q-S11-13, Q-S11-15): no browser notifications while it is on; badges and
          counts keep working; teammates see a moon on the avatar. */}
      <fieldset className="flex flex-col gap-200" disabled={dndBusy}>
        <legend className="small mb-200 text-ink-muted">Do not disturb</legend>
        <div className="flex flex-wrap gap-200">
          {DND_CHOICES.map((choice) => (
            <button
              key={choice.value}
              type="button"
              aria-pressed={activeChoice === choice.value}
              onClick={() => void chooseDnd(choice.value)}
              className="h-control rounded-md border border-ink-muted px-300 body text-ink aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              {choice.label}
            </button>
          ))}
        </div>
        {ownDnd && (
          <div className="flex flex-wrap items-center gap-200">
            <p data-dnd-until={ownDnd.until ?? ""} className="body">
              {ownDnd.until === null
                ? "Do not disturb is on until you turn it off"
                : `Do not disturb is on until ${describeEnd(new Date(ownDnd.until), new Date())}`}
            </p>
            <button
              type="button"
              onClick={() => void changeDnd(() => presence.clearDnd(), null)}
              className="h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              Turn off
            </button>
          </div>
        )}
        {dndFailed && (
          <p role="alert" className="small text-danger">
            Couldn&apos;t change do not disturb. Try again.
          </p>
        )}
      </fieldset>

      <NotificationSwitch />
    </>
  );
}

/** The choice an end in force most likely came from, when this dialog didn't make it. */
function inferChoice(until: string): DndChoiceValue {
  const at = new Date(until);
  if (at.getHours() === 9 && at.getMinutes() === 0) return "tomorrow";
  return at.getTime() - Date.now() <= 31 * 60_000 ? "30m" : "1h";
}
