"use client";

import { AlarmClock } from "lucide-react";
import { useState } from "react";
import { TimeMenu } from "@/components/timers/time-menu";
import type { ErrorBody } from "@/lib/contracts/errors";
import { describeTime, reminderPresets } from "@/lib/timers/presets";
import { useViewerTimeZone } from "@/lib/timers/zone";

// AC-94 · "Remind me" on a message (docs/screens.md SCR-04 "Remind me"). A standalone action so it
// can move into Slice 16's More menu (built from item descriptors) at merge: `useRemindMe` holds
// the behaviour and `RemindAction` is today's hover-bar button. Shown to anyone who can read the
// message (PRD §2.2); the server checks again.

/** What a refused reminder says (docs/api.md §2 codes). */
function reminderError(code: string | undefined): string {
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

/** The behaviour of "Remind me", for any menu that offers it. */
export function useRemindMe(messageId: string) {
  const zone = useViewerTimeZone();
  const [confirmed, setConfirmed] = useState<Date | null>(null);

  async function remind(at: Date): Promise<string | null> {
    try {
      const response = await fetch("/api/reminders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId, remindAt: at.toISOString() }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as ErrorBody | null;
        return reminderError(body?.error.code);
      }
    } catch {
      return "Couldn't set the reminder. Try again.";
    }
    setConfirmed(at);
    return null;
  }

  return {
    zone,
    presets: reminderPresets,
    remind,
    /** "I'll remind you Tue 3 Dec, 9:00 AM." after a reminder is set. */
    confirmation: confirmed ? `I'll remind you ${describeTime(confirmed, zone)}.` : null,
  };
}

export function RemindAction({ messageId }: { messageId: string }) {
  const { zone, presets, remind, confirmation } = useRemindMe(messageId);
  return (
    <>
      <TimeMenu
        label="Remind me about this message"
        heading="Remind me"
        presets={presets}
        zone={zone}
        submitLabel="Set reminder"
        onPick={remind}
        triggerClassName="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <AlarmClock aria-hidden size={16} />
      </TimeMenu>
      <span role="status" className="sr-only">
        {confirmation ?? ""}
      </span>
    </>
  );
}
