"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ChannelAccess } from "@/lib/channels/access";
import {
  encodeMentions,
  insertMention,
  mentionQuery,
  type MentionQuery,
  type Pick,
} from "@/lib/messages/compose";
import { composerLimit } from "@/lib/messages/limit";
import { useSupabase } from "@/lib/realtime/provider";
import { Avatar } from "./message-list";

interface ComposerProps {
  channelId: string;
  channelName: string;
  /** The draft lives with the channel screen, so unsent text survives a 403 (ADR-0004). */
  value: string;
  onChange: (value: string) => void;
  /** The stored body: picked mentions are `<@id>` tokens (ADR-0007). */
  onSend: (body: string) => void;
  /** Why the last send came back (a 413 from a client that skipped the check, AC-41). */
  error?: string | null;
  /** The thread panel's compact composer (SCR-05): its own id, label and placeholder. */
  id?: string;
  label?: string;
  placeholder?: string;
}

interface Candidate {
  id: string;
  display_name: string;
  avatar_color: number;
}

/**
 * Message composer (handoff §2 Composer, full). Enter sends; Shift+Enter adds a new line. From
 * 3,500 characters a counter shows; above 4,000 Send is disabled and Enter is blocked (AC-41). The
 * counter counts the stored body, mention tokens included (Q-S5-7). Typing "@" opens the
 * MentionMenu (AC-22): channel members only, from `mention_candidates` under RLS (AC-21).
 */
export function Composer(props: ComposerProps) {
  const { channelId, channelName, value, onChange, onSend, error, ...field } = props;
  const supabase = useSupabase();
  const [picks, setPicks] = useState<Pick[]>([]);
  const area = useRef<HTMLTextAreaElement>(null);
  const caretAfterPick = useRef<number | null>(null);
  const [query, setQuery] = useState<MentionQuery | null>(null);
  const [results, setResults] = useState<{ prefix: string; people: Candidate[] } | null>(null);
  const [active, setActive] = useState(0);
  const stored = encodeMentions(value, picks);
  const limit = composerLimit(stored);
  const id = field.id ?? "composer";
  const hint = `${id}-limit`;
  const listId = `${id}-mentions`;

  // Debounced lookup of the typed prefix; only the latest answer is kept.
  const prefix = query?.prefix;
  useEffect(() => {
    if (prefix === undefined) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const { data, error: failed } = await supabase.rpc("mention_candidates", {
        channel: channelId,
        prefix,
      });
      if (cancelled) return;
      setResults({ prefix, people: failed ? [] : (data ?? []) });
      setActive(0);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [supabase, channelId, prefix]);

  useEffect(() => {
    const el = area.current;
    if (el && caretAfterPick.current !== null) {
      el.setSelectionRange(caretAfterPick.current, caretAfterPick.current);
      caretAfterPick.current = null;
    }
  });

  const people = query && results?.prefix === query.prefix ? results.people : null;
  const open = people !== null;

  function track(text: string, caret: number | null) {
    setQuery(caret === null ? null : mentionQuery(text, caret));
  }

  function pick(person: Candidate) {
    const el = area.current;
    if (!query || !el) return;
    const next = insertMention(value, query, el.selectionStart, person.display_name);
    setPicks((current) => [...current, { id: person.id, name: person.display_name }]);
    caretAfterPick.current = next.caret;
    setQuery(null);
    onChange(next.value);
  }

  function send() {
    const text = value.trim();
    if (!text || limit.over) return;
    onSend(encodeMentions(text, picks));
    setPicks([]);
    setQuery(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      setQuery(null);
      return;
    }
    if (open && people.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((current) => (current + step + people.length) % people.length);
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.nativeEvent.isComposing) {
        event.preventDefault();
        pick(people[Math.min(active, people.length - 1)]);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  const optionId = (index: number) => `${listId}-${index}`;
  const activeIndex = people && people.length > 0 ? Math.min(active, people.length - 1) : -1;

  return (
    <form
      className="relative flex flex-wrap items-end gap-200"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {open && (
        // handoff §2 MentionMenu: highlighted row · no match.
        <div className="absolute bottom-full left-0 z-10 mb-100 w-full max-w-sm rounded-md border border-ink-muted bg-surface p-100 shadow-modal">
          {people.length === 0 ? (
            <p role="status" className="small p-200 text-ink-muted">
              No one by that name in this channel
            </p>
          ) : (
            <ul id={listId} role="listbox" aria-label="People in this channel">
              {people.map((person, index) => (
                <li
                  key={person.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseDown={(event) => {
                    event.preventDefault(); // keep focus in the text area
                    pick(person);
                  }}
                  className="flex h-row cursor-pointer items-center gap-200 rounded-sm px-200 body text-ink aria-selected:bg-accent aria-selected:text-on-accent"
                >
                  <Avatar name={person.display_name} color={person.avatar_color} />
                  {person.display_name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <label htmlFor={id} className="sr-only">
        {field.label ?? `Message #${channelName}`}
      </label>
      <textarea
        ref={area}
        id={id}
        rows={2}
        value={value}
        placeholder={field.placeholder ?? `Message #${channelName}`}
        onChange={(event) => {
          onChange(event.target.value);
          track(event.target.value, event.target.selectionStart);
        }}
        onSelect={(event) => {
          const el = event.currentTarget;
          if (el.selectionStart === el.selectionEnd) track(el.value, el.selectionStart);
        }}
        onBlur={() => setQuery(null)}
        onKeyDown={onKeyDown}
        aria-autocomplete="list"
        aria-controls={open && people.length > 0 ? listId : undefined}
        aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-invalid={limit.over || undefined}
        aria-describedby={limit.counter || error ? hint : undefined}
        className="body min-h-input flex-1 resize-none rounded-md border border-ink-muted bg-surface p-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      <button
        type="submit"
        disabled={!value.trim() || limit.over}
        className="h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
      >
        Send
      </button>
      {(limit.counter || error) && (
        <p
          id={hint}
          aria-live="polite"
          className={`small w-full ${limit.over || error ? "text-danger" : "text-ink-muted"}`}
        >
          {error && <span>{error} </span>}
          {limit.counter}
        </p>
      )}
    </form>
  );
}

interface DisabledComposerProps {
  access: Exclude<ChannelAccess, { kind: "member" }>;
  joining: boolean;
  error: string | null;
  onJoin: () => void;
}

/**
 * Composer, disabled-with-reason (handoff §2): a reason, an optional detail line and at most one
 * action (AC-14 (1), (6)). "Request to join" is Slice 7 (AC-32), so a non-member has no action.
 */
export function DisabledComposer({ access, joining, error, onJoin }: DisabledComposerProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-300 rounded-md border border-ink-muted p-300">
      <div>
        <p className="body-strong text-ink">{access.reason}</p>
        {access.kind === "can-join" && access.detail && (
          <p className="small text-ink-muted">{access.detail}</p>
        )}
        {error && (
          <p role="alert" className="small text-danger">
            {error}
          </p>
        )}
      </div>
      {access.kind === "can-join" && (
        <button
          type="button"
          onClick={onJoin}
          disabled={joining}
          aria-busy={joining}
          className="h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
        >
          Join channel
        </button>
      )}
    </div>
  );
}
