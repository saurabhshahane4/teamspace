"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "@/components/channel/message-list";
import type { DmParticipant } from "@/lib/contracts/channels";
import { getBrowserClient } from "@/lib/supabase/browser";

// SCR-09 "To" field (AC-42, AC-43, AC-44): a combobox over `dm_candidates`, which returns only
// people the caller may message (a guest the caller shares no channel with never appears), and the
// chips of the people chosen. Used by "New message" and by "Add people" in a group.

type Status = "loading" | "ready" | "error";

const INPUT =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";

export function PeoplePicker({
  workspaceId,
  selected,
  onChange,
  max,
  excludeIds = [],
}: {
  workspaceId: string;
  selected: DmParticipant[];
  onChange: (next: DmParticipant[]) => void;
  /** How many more people may be chosen. */
  max: number;
  /** People already in the conversation, never offered. */
  excludeIds?: readonly string[];
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DmParticipant[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // The first read is immediate; typing waits a moment so each keystroke isn't a request.
    const timer = setTimeout(
      async () => {
        const { data, error } = await getBrowserClient().rpc("dm_candidates", {
          ws: workspaceId,
          prefix: query.trim(),
        });
        if (cancelled) return;
        if (error) {
          setStatus("error");
          return;
        }
        setResults(
          (data ?? []).map((row) => ({
            id: row.id,
            displayName: row.display_name,
            avatarColor: row.avatar_color,
            role: row.role,
          })),
        );
        setStatus("ready");
      },
      query ? 150 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspaceId, query]);

  const taken = new Set([...selected.map((p) => p.id), ...excludeIds]);
  const shown = results.filter((p) => !taken.has(p.id));
  const full = selected.length >= max;
  const current = Math.min(active, Math.max(shown.length - 1, 0));

  // Arrow keys can move the highlight past the list's scroll area; keep it in view.
  useEffect(() => {
    document.getElementById(`${id}-option-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [id, current]);

  function pick(person: DmParticipant | undefined) {
    if (!person || full) return;
    onChange([...selected, person]);
    setQuery("");
    setActive(0);
    input.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (shown.length > 0)
        setActive(
          (event.key === "ArrowDown" ? current + 1 : current - 1 + shown.length) % shown.length,
        );
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      // Enter picks the highlighted person; the dialog's own buttons submit.
      event.preventDefault();
      pick(shown[current]);
    } else if (event.key === "Backspace" && query === "" && selected.length > 0) {
      onChange(selected.slice(0, -1));
    }
  }

  return (
    <div className="flex flex-col gap-200">
      {selected.length > 0 && (
        <ul aria-label="Chosen people" className="flex flex-wrap gap-100">
          {selected.map((person) => (
            <li
              key={person.id}
              className="flex items-center gap-100 rounded-pill border border-ink-muted py-100 pl-200 pr-100"
            >
              <span className="body">{person.displayName}</span>
              {person.role === "guest" && <span className="small text-ink-muted">Guest</span>}
              <button
                type="button"
                aria-label={`Remove ${person.displayName}`}
                onClick={() => {
                  onChange(selected.filter((p) => p.id !== person.id));
                  input.current?.focus();
                }}
                className="flex size-control-sm items-center justify-center rounded-pill text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                <X aria-hidden size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-100">
        <label htmlFor={`${id}-to`} className="body-strong">
          To
        </label>
        <input
          ref={input}
          id={`${id}-to`}
          role="combobox"
          aria-expanded={!full && shown.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={!full && shown.length > 0 ? `${id}-option-${current}` : undefined}
          autoComplete="off"
          disabled={full}
          value={query}
          placeholder={full ? "" : "Type a name"}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className={INPUT}
        />
      </div>
      {full ? (
        <p role="status" className="small text-ink-muted">
          {`That's the most you can choose (${max}).`}
        </p>
      ) : status === "error" ? (
        <p role="status" className="small text-danger">
          Couldn&apos;t load people. Try again.
        </p>
      ) : status === "loading" ? (
        <p role="status" className="small text-ink-muted">
          Loading people
        </p>
      ) : shown.length === 0 ? (
        <p role="status" className="small text-ink-muted">
          No one by that name
        </p>
      ) : (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="People"
          className="flex max-h-60 flex-col gap-050 overflow-y-auto rounded-lg border border-ink-muted p-100"
        >
          {shown.map((person, index) => (
            <li
              key={person.id}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={index === current}
              onMouseDown={(event) => {
                event.preventDefault(); // keep focus in the field
                pick(person);
              }}
              onMouseMove={() => setActive(index)}
              // A row is as tall as the avatar plus padding: `h-row` is the 28 px sidebar row, and
              // the 36 px avatar overflowed it.
              className="group flex cursor-pointer items-center gap-200 rounded-md px-200 py-100 body text-ink aria-selected:bg-accent aria-selected:text-on-accent"
            >
              {/* The ring keeps an avatar whose fill matches the accent visible on the active row. */}
              <span className="flex shrink-0 rounded-md group-aria-selected:ring-2 group-aria-selected:ring-on-accent">
                <Avatar name={person.displayName} color={person.avatarColor} person={person.id} />
              </span>
              <span className="min-w-0 truncate">{person.displayName}</span>
              {person.role === "guest" && (
                <span className="ml-auto shrink-0 small text-ink-muted group-aria-selected:text-on-accent">
                  Guest
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
