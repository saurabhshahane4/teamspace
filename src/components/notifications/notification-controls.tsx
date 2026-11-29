"use client";

import { useState } from "react";
import { primaryButtonClass } from "@/components/auth/form-styles";
import { useNotifications } from "@/lib/notifications/provider";

const SECONDARY =
  "flex h-control items-center justify-center rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * The opt-in banner (SCR-11, AC-52): shown on workspace pages until the person turns notifications
 * on or says "Not now" in this browser. Only "Turn on" asks the browser for permission, so the
 * permission dialog always follows a click. It says plainly that a closed tab gets nothing
 * (ADR-0019).
 */
export function NotificationPrompt() {
  const notifications = useNotifications();
  const [blocked, setBlocked] = useState(false);
  if (!notifications || (!notifications.promptVisible && !blocked)) return null;

  return (
    <section
      aria-label="Notifications"
      className="flex flex-wrap items-center gap-x-400 gap-y-200 border-b border-ink-muted bg-surface px-400 py-200"
    >
      <p className="body min-w-0 flex-1 basis-[16rem]">
        {blocked
          ? "Notifications are blocked in your browser settings. Allow them for this site to turn them on."
          : "Get notified about mentions and direct messages. This works while teamspace is open in a tab; you won't be notified when it's closed."}
      </p>
      <div className="flex items-center gap-200">
        {!blocked && (
          <button
            type="button"
            className={primaryButtonClass}
            onClick={async () => {
              if ((await notifications.enable()) === "blocked") setBlocked(true);
            }}
          >
            Turn on
          </button>
        )}
        <button
          type="button"
          className={SECONDARY}
          onClick={() => {
            notifications.dismiss();
            setBlocked(false);
          }}
        >
          {blocked ? "Close" : "Not now"}
        </button>
      </div>
    </section>
  );
}

/**
 * "Browser notifications" (SCR-10, SCR-11): a switch for this browser. Turning it on asks the
 * browser for permission from this click; a blocked or unsupported browser says so and leaves the
 * switch off.
 */
export function NotificationSwitch() {
  const notifications = useNotifications();
  const [failed, setFailed] = useState(false);
  if (!notifications) return null;
  const blocked = notifications.permission === "denied";
  const disabled = blocked || !notifications.supported;

  return (
    <div className="flex flex-col gap-100">
      <label className="flex items-start gap-200 body">
        <input
          type="checkbox"
          role="switch"
          checked={notifications.enabled}
          disabled={disabled}
          onChange={async (event) => {
            setFailed(false);
            if (!event.target.checked) return notifications.disable();
            if ((await notifications.enable()) === "blocked") setFailed(true);
          }}
          className="mt-050 size-400 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        />
        <span>Notify me about mentions and direct messages in this browser</span>
      </label>
      <p className="small text-ink-muted">Only works while teamspace is open in a tab.</p>
      {(blocked || failed) && (
        <p role="status" className="small text-ink">
          Notifications are blocked in your browser settings. Allow them for this site, then turn
          this on.
        </p>
      )}
      {!notifications.supported && (
        <p role="status" className="small text-ink">
          This browser can&apos;t show notifications.
        </p>
      )}
    </div>
  );
}
