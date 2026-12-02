"use client";

import { AlarmClock, CalendarClock, Clock, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { TimeMenu } from "@/components/timers/time-menu";
import { activityHref } from "@/lib/activity/href";
import type { ErrorBody } from "@/lib/contracts/errors";
import { notSentReason } from "@/lib/contracts/timers";
import { parseTimersChanged } from "@/lib/contracts/timers";
import { encodeMentions } from "@/lib/messages/compose";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";
import { describeTime, schedulePresets } from "@/lib/timers/presets";
import {
  readScheduled,
  type ReminderItem,
  type ScheduledItem,
  type ScheduledView,
} from "@/lib/timers/read";
import { useViewerTimeZone } from "@/lib/timers/zone";

// SCR-21 · Scheduled (AC-93, AC-94; docs/screens.md SCR-21). The person's waiting and failed
// scheduled messages, soonest first, each with Edit, Send now, Reschedule and Delete; a message
// that couldn't be sent says why and can only be deleted. Below, their waiting reminders with
// "Go to message" and "Cancel reminder". Every change goes through /api; the list re-reads under
// RLS after each one and on `timers.changed` (another tab, or the timer sending one). Text is
// plain: React text nodes only (security rule 7).

const PRIMARY =
  "flex h-control items-center justify-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const SECONDARY =
  "flex h-control items-center justify-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const DANGER =
  "flex h-control items-center justify-center gap-100 rounded-md bg-danger px-300 body-strong text-on-danger disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface ScheduledScreenProps {
  workspaceId: string;
  initial: ScheduledView | null;
  initialFailed: boolean;
}

async function call(path: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.ok) return null;
    const failure = (await response.json().catch(() => null)) as ErrorBody | null;
    return failure?.error.code ?? "internal_error";
  } catch {
    return "internal_error";
  }
}

/** What a refused action says on the row (docs/api.md §2 codes). */
function actionError(code: string): string {
  switch (code) {
    case "channel_not_found":
    case "not_a_member":
      return "Not sent: you can't post there any more.";
    case "scheduled_not_pending":
    case "scheduled_not_found":
      return "This message has already been sent or deleted.";
    case "message_too_long":
      return "Messages can be up to 4,000 characters.";
    case "validation_failed":
      return "Check the text and the time, then try again.";
    case "rate_limited":
      return "Too many messages at once. Try again shortly.";
    default:
      return "Something went wrong. Try again.";
  }
}

export function ScheduledScreen({ workspaceId, initial, initialFailed }: ScheduledScreenProps) {
  const supabase = useSupabase();
  const zone = useViewerTimeZone();
  const [view, setView] = useState<ScheduledView>(initial ?? { messages: [], reminders: [] });
  const [failed, setFailed] = useState(initialFailed);
  const [loading, setLoading] = useState(false);
  const [announce, setAnnounce] = useState("");
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const next = await readScheduled(supabase, workspaceId);
      if (request !== latest.current) return;
      setView(next);
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [supabase, workspaceId]);

  useUserEvents(
    (event, payload) => {
      if (event === "timers.changed" && parseTimersChanged(payload)) void reload();
      if (event === "membership.changed") void reload();
    },
    () => void reload(),
  );

  const done = useCallback(
    async (message: string) => {
      setAnnounce(message);
      await reload();
    },
    [reload],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-500 p-400">
        <div className="flex flex-col gap-050">
          <h1 tabIndex={-1} className="title outline-none">
            Scheduled
          </h1>
          <p className="small text-ink-muted">Only you can see these. Times are in {zone}.</p>
          <p role="status" className="sr-only">
            {announce}
          </p>
        </div>

        {failed && (
          <div className="flex flex-wrap items-center gap-200">
            <p role="alert" className="body text-danger">
              Couldn&apos;t load your scheduled messages. Try again.
            </p>
            <button
              type="button"
              className={SECONDARY}
              disabled={loading}
              onClick={() => void reload()}
            >
              Retry
            </button>
          </div>
        )}

        <section aria-labelledby="scheduled-messages" className="flex flex-col gap-200">
          <h2 id="scheduled-messages" className="heading flex items-center gap-150">
            <CalendarClock aria-hidden size={16} />
            Messages
          </h2>
          {view.messages.length === 0 ? (
            <p className="body text-ink-muted">
              No scheduled messages. Use the arrow beside Send to schedule one.
            </p>
          ) : (
            <ul
              aria-label="Scheduled messages"
              className="flex flex-col divide-y divide-ink-muted/30"
            >
              {view.messages.map((item) => (
                <li key={item.id}>
                  <ScheduledRow item={item} zone={zone} onDone={done} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="scheduled-reminders" className="flex flex-col gap-200">
          <h2 id="scheduled-reminders" className="heading flex items-center gap-150">
            <AlarmClock aria-hidden size={16} />
            Reminders
          </h2>
          {view.reminders.length === 0 ? (
            <p className="body text-ink-muted">
              No reminders. Use &ldquo;Remind me&rdquo; on a message to set one.
            </p>
          ) : (
            <ul aria-label="Reminders" className="flex flex-col divide-y divide-ink-muted/30">
              {view.reminders.map((item) => (
                <li key={item.id}>
                  <ReminderRow workspaceId={workspaceId} item={item} zone={zone} onDone={done} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function ScheduledRow({
  item,
  zone,
  onDone,
}: {
  item: ScheduledItem;
  zone: string;
  onDone: (message: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.editable.text);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const editorId = useId();
  const when = describeTime(new Date(item.sendAt), zone);
  const label = item.where ?? "a conversation you can no longer see";

  useEffect(() => {
    if (editing) editor.current?.focus();
  }, [editing]);

  async function run(action: () => Promise<string | null>, success: string) {
    setBusy(true);
    setError(null);
    const code = await action();
    setBusy(false);
    if (code) {
      setError(actionError(code));
      if (code === "channel_not_found" || code === "not_a_member") await onDone("");
      return false;
    }
    await onDone(success);
    return true;
  }

  const path = `/api/scheduled/${item.id}`;

  return (
    <article
      aria-label={`Scheduled message to ${label}`}
      data-scheduled-item
      className="flex flex-col gap-150 px-200 py-300"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-200">
        <p className="body-strong">
          To {label}
          {item.parentId && <span className="small text-ink-muted"> (thread reply)</span>}
        </p>
        {item.status === "pending" ? (
          <p className="small text-ink-muted" suppressHydrationWarning>
            <Clock aria-hidden size={12} className="mr-050 inline" />
            Sends {when}
          </p>
        ) : (
          <p className="small text-danger">{notSentReason(item.failureCode)}</p>
        )}
      </div>

      {editing ? (
        <form
          className="flex flex-col gap-200"
          onSubmit={(event) => {
            event.preventDefault();
            const body = encodeMentions(text.trim(), item.editable.picks);
            if (!body) {
              setError("Write a message first.");
              return;
            }
            void run(() => call(path, "PATCH", { body }), "Scheduled message updated.").then(
              (ok) => ok && setEditing(false),
            );
          }}
        >
          <label htmlFor={editorId} className="sr-only">
            Edit scheduled message
          </label>
          <textarea
            id={editorId}
            ref={editor}
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setEditing(false);
                setText(item.editable.text);
              }
            }}
            className="body rounded-md border border-ink-muted bg-surface p-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          />
          <div className="flex gap-200">
            <button type="submit" className={PRIMARY} disabled={busy}>
              Save
            </button>
            <button
              type="button"
              className={SECONDARY}
              onClick={() => {
                setEditing(false);
                setText(item.editable.text);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p className="body line-clamp-4 whitespace-pre-wrap break-words">{item.excerpt}</p>
      )}

      {confirming ? (
        <div
          role="group"
          aria-label="Delete scheduled message"
          className="flex flex-wrap items-center gap-200"
        >
          <p className="body">Delete this scheduled message?</p>
          <button
            type="button"
            className={DANGER}
            disabled={busy}
            onClick={() => void run(() => call(path, "DELETE"), "Scheduled message deleted.")}
          >
            Delete
          </button>
          <button type="button" className={SECONDARY} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : (
        !editing && (
          <div className="flex flex-wrap items-center gap-200">
            {item.status === "pending" && (
              <>
                <button
                  type="button"
                  className={SECONDARY}
                  disabled={busy}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={busy}
                  onClick={() => void run(() => call(`${path}/send`, "POST"), "Message sent.")}
                >
                  {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
                  Send now
                </button>
                <TimeMenu
                  label="Reschedule"
                  heading="Reschedule"
                  presets={schedulePresets}
                  zone={zone}
                  submitLabel="Reschedule"
                  onPick={async (at) => {
                    const code = await call(path, "PATCH", { sendAt: at.toISOString() });
                    if (code) return actionError(code);
                    await onDone(`Rescheduled for ${describeTime(at, zone)}.`);
                    return null;
                  }}
                  triggerClassName={SECONDARY}
                >
                  Reschedule
                </TimeMenu>
              </>
            )}
            <button
              type="button"
              className={SECONDARY}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Delete
            </button>
          </div>
        )
      )}
      {error && (
        <p role="alert" className="small text-danger">
          {error}
        </p>
      )}
    </article>
  );
}

function ReminderRow({
  workspaceId,
  item,
  zone,
  onDone,
}: {
  workspaceId: string;
  item: ReminderItem;
  zone: string;
  onDone: (message: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = item.author ?? "Someone";
  const where = item.where ?? "a conversation";
  return (
    <article
      aria-label={`Reminder about a message from ${who}`}
      data-reminder-item
      className="flex flex-col gap-150 px-200 py-300"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-200">
        <p className="body-strong">
          A message from {who} in {where}
        </p>
        <p className="small text-ink-muted" suppressHydrationWarning>
          Reminds you {describeTime(new Date(item.remindAt), zone)}
        </p>
      </div>
      <p className="body line-clamp-3 break-words">{item.excerpt}</p>
      <div className="flex flex-wrap items-center gap-200">
        <Link
          href={activityHref(workspaceId, {
            channelId: item.channelId,
            id: item.messageId,
            parentId: item.parentId,
          })}
          className={SECONDARY}
        >
          Go to message
        </Link>
        <button
          type="button"
          className={SECONDARY}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const code = await call(`/api/reminders/${item.id}`, "DELETE");
            setBusy(false);
            if (code) setError("Couldn't cancel the reminder. Try again.");
            else await onDone("Reminder cancelled.");
          }}
        >
          Cancel reminder
        </button>
      </div>
      {error && (
        <p role="alert" className="small text-danger">
          {error}
        </p>
      )}
    </article>
  );
}
