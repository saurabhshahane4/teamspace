"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { NotificationSwitch } from "@/components/notifications/notification-controls";
import { SaveStatus, SwitchSetting, sendJson, useAutosave } from "@/components/settings/autosave";
import { minutesToTime, timeToMinutes, type DndSchedule } from "@/lib/settings/schedule";

const DAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 0, short: "Sun", long: "Sunday" },
] as const;

const SECONDARY =
  "flex h-control items-center justify-center rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

export interface MutedConversation {
  id: string;
  label: string;
}

interface NotificationsSettingsProps {
  kinds: { notifyDms: boolean; notifyMentions: boolean; notifyReplies: boolean };
  schedule: DndSchedule | null;
  timeZone: string | null;
  muted: MutedConversation[];
}

const DEFAULT_SCHEDULE: DndSchedule = {
  enabled: true,
  days: [1, 2, 3, 4, 5],
  startMinute: 22 * 60,
  endMinute: 7 * 60,
};

/**
 * SCR-15 · Notifications (AC-67): the browser switch (per browser, ADR-0019), which kinds notify,
 * muted conversations with "Unmute", and the do-not-disturb schedule. The kinds filter browser
 * notifications only; Activity keeps everything (Q-S14-4). Each control saves on its own (AC-72).
 */
export function NotificationsSettings({
  kinds,
  schedule,
  timeZone,
  muted,
}: NotificationsSettingsProps) {
  const router = useRouter();
  const save = (body: Record<string, boolean>) => async () => {
    const result = await sendJson("PATCH", "/api/me/preferences", body);
    if (result.ok) router.refresh();
    return result;
  };

  return (
    <div className="flex flex-col gap-600">
      <section aria-labelledby="browser-title" className="flex max-w-md flex-col gap-300">
        <h2 id="browser-title" className="body-strong">
          Browser notifications
        </h2>
        <NotificationSwitch />
      </section>

      <section aria-labelledby="kinds-title" className="flex max-w-md flex-col gap-300">
        <h2 id="kinds-title" className="body-strong">
          Notify me about
        </h2>
        <p className="small text-ink-muted">
          These choose which browser notifications you get. Your Activity list keeps everything.
        </p>
        <SwitchSetting
          name="notifyDms"
          label="Direct messages"
          initial={kinds.notifyDms}
          save={(value) => save({ notifyDms: value })()}
        />
        <SwitchSetting
          name="notifyMentions"
          label="Mentions"
          initial={kinds.notifyMentions}
          save={(value) => save({ notifyMentions: value })()}
        />
        <SwitchSetting
          name="notifyReplies"
          label="Thread replies"
          initial={kinds.notifyReplies}
          save={(value) => save({ notifyReplies: value })()}
        />
      </section>

      <MutedList initial={muted} />
      <ScheduleForm initial={schedule} timeZone={timeZone} />
    </div>
  );
}

function MutedList({ initial }: { initial: MutedConversation[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const { state, run } = useAutosave();

  async function unmute(item: MutedConversation) {
    const result = await run(() => sendJson("DELETE", `/api/channels/${item.id}/mute`));
    if (!result.ok) return;
    setItems((current) => current.filter((entry) => entry.id !== item.id));
    router.refresh();
  }

  return (
    <section aria-labelledby="muted-title" className="flex max-w-md flex-col gap-300">
      <h2 id="muted-title" className="body-strong">
        Muted conversations
      </h2>
      {items.length === 0 ? (
        <p className="body text-ink-muted">No muted conversations.</p>
      ) : (
        <ul className="flex flex-col gap-200">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-300">
              <span className="body min-w-0 truncate">{item.label}</span>
              <button
                type="button"
                className={SECONDARY}
                aria-label={`Unmute ${item.label}`}
                onClick={() => void unmute(item)}
              >
                Unmute
              </button>
            </li>
          ))}
        </ul>
      )}
      <SaveStatus state={state} />
    </section>
  );
}

function ScheduleForm({
  initial,
  timeZone,
}: {
  initial: DndSchedule | null;
  timeZone: string | null;
}) {
  const id = useId();
  const [schedule, setSchedule] = useState<DndSchedule>(
    initial ?? { ...DEFAULT_SCHEDULE, enabled: false },
  );
  const saved = useRef<DndSchedule>(schedule);
  const { state, run } = useAutosave();

  async function commit(next: DndSchedule) {
    setSchedule(next);
    const result = await run(() =>
      sendJson("PUT", "/api/me/dnd-schedule", {
        enabled: next.enabled,
        days: [...next.days],
        start: minutesToTime(next.startMinute),
        end: minutesToTime(next.endMinute),
      }),
    );
    if (result.ok) saved.current = next;
    else setSchedule(saved.current); // the previous schedule comes back
  }

  const toggleDay = (day: number) =>
    commit({
      ...schedule,
      days: schedule.days.includes(day)
        ? schedule.days.filter((entry) => entry !== day)
        : [...schedule.days, day].sort(),
    });
  const setTime = (key: "startMinute" | "endMinute", value: string) => {
    const minutes = timeToMinutes(value);
    if (minutes !== null) void commit({ ...schedule, [key]: minutes });
  };

  return (
    <section aria-labelledby={`${id}-title`} className="flex max-w-md flex-col gap-300">
      <h2 id={`${id}-title`} className="body-strong">
        Do not disturb schedule
      </h2>
      <label className="flex items-start gap-200 body">
        <input
          type="checkbox"
          role="switch"
          checked={schedule.enabled}
          onChange={(event) =>
            void commit(
              event.target.checked && schedule.days.length === 0
                ? { ...DEFAULT_SCHEDULE }
                : { ...schedule, enabled: event.target.checked },
            )
          }
          className="mt-050 size-400 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        />
        <span>Turn on do not disturb on a schedule</span>
      </label>
      <fieldset className="flex flex-col gap-200">
        <legend className="small mb-100 text-ink-muted">Days</legend>
        <div className="flex flex-wrap gap-200">
          {DAYS.map((day) => (
            <button
              key={day.value}
              type="button"
              aria-pressed={schedule.days.includes(day.value)}
              aria-label={day.long}
              onClick={() => void toggleDay(day.value)}
              className="h-control rounded-md border border-ink-muted px-300 body text-ink aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              {day.short}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-400">
        <label className="flex flex-col gap-100 body">
          From
          <input
            type="time"
            value={minutesToTime(schedule.startMinute)}
            onChange={(event) => setTime("startMinute", event.target.value)}
            className="h-input rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          />
        </label>
        <label className="flex flex-col gap-100 body">
          To
          <input
            type="time"
            value={minutesToTime(schedule.endMinute)}
            onChange={(event) => setTime("endMinute", event.target.value)}
            className="h-input rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          />
        </label>
      </div>
      <p className="small text-ink-muted">
        Uses your time zone, {timeZone ?? "UTC until you set one"}. An end earlier than the start
        runs into the next morning. Colleagues can see these hours.
      </p>
      <SaveStatus state={state} />
    </section>
  );
}
