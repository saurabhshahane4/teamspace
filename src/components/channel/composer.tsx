"use client";

import { Loader2, Paperclip } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { declinedDetail, type ChannelAccess } from "@/lib/channels/access";
import { conversationLabel } from "@/lib/channels/label";
import type { ChannelKind } from "@/lib/contracts/channels";
import type { Attachment } from "@/lib/contracts/files";
import { useAttachments } from "@/lib/files/use-attachments";
import {
  encodeMentions,
  insertMention,
  mentionQuery,
  type MentionQuery,
} from "@/lib/messages/compose";
import type { Draft } from "@/lib/drafts/store";
import { composerLimit } from "@/lib/messages/limit";
import { useSupabase } from "@/lib/realtime/provider";
import { Avatar } from "./message-list";
import { PendingFiles } from "./pending-files";

interface ComposerProps {
  channelId: string;
  channelName: string;
  /** A direct message reads "Message Priya", a channel "Message #general" (SCR-09). */
  kind?: ChannelKind;
  /**
   * The unsent text and the mentions picked in it (AC-62). It lives in the browser's draft store,
   * so it survives switching conversations, a reload and a refused send (ADR-0004).
   */
  draft: Draft;
  onDraftChange: (draft: Draft) => void;
  /** ↑ in an empty composer: edit your last message (AC-63, Q-S8-17). */
  onEditLast?: () => void;
  /**
   * The stored body (picked mentions are `<@id>` tokens, ADR-0007; empty for a message of files
   * only, Q-S12-5) and the uploaded files to attach, in order (AC-55).
   */
  onSend: (body: string, attachments: Attachment[]) => void;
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
  const {
    channelId,
    channelName,
    kind = "channel",
    draft,
    onDraftChange,
    onEditLast,
    onSend,
    error,
    ...field
  } = props;
  const supabase = useSupabase();
  const files = useAttachments(channelId);
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { text: value, picks } = draft;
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
    caretAfterPick.current = next.caret;
    setQuery(null);
    onDraftChange({
      text: next.value,
      picks: [
        ...picks.filter((existing) => existing.id !== person.id),
        { id: person.id, name: person.display_name },
      ],
    });
  }

  function send() {
    const text = value.trim();
    if ((!text && files.ready.length === 0) || limit.over || files.busy) return;
    onSend(encodeMentions(text, picks), files.ready);
    files.clear();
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
      return;
    }
    // AC-63: ↑ in an empty composer edits your last message (a mention menu keeps its own arrows).
    if (
      event.key === "ArrowUp" &&
      onEditLast &&
      value === "" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      onEditLast();
    }
  }

  /** AC-55: files dropped on the composer. */
  function onDrop(event: DragEvent<HTMLFormElement>) {
    event.preventDefault();
    setDragging(false);
    files.add([...event.dataTransfer.files]);
  }

  /** AC-55: files pasted into the text area (a screenshot); a text-only paste is left alone. */
  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = [...event.clipboardData.files];
    if (pasted.length === 0) return;
    event.preventDefault();
    files.add(pasted);
  }

  const optionId = (index: number) => `${listId}-${index}`;
  const activeIndex = people && people.length > 0 ? Math.min(active, people.length - 1) : -1;

  return (
    <form
      className={
        "relative flex flex-wrap items-end gap-200 rounded-md " +
        (dragging ? "outline-2 outline-offset-2 outline-dashed outline-accent" : "")
      }
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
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
                  <Avatar
                    name={person.display_name}
                    color={person.avatar_color}
                    person={person.id}
                  />
                  {person.display_name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {dragging && (
        <p className="small w-full text-accent" role="status">
          Drop files to attach
        </p>
      )}
      <PendingFiles items={files.items} onRemove={files.remove} onRetry={files.retry} />
      {files.errors.length > 0 && (
        <div role="alert" className="small w-full text-danger">
          {files.errors.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          files.add([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        aria-label="Attach files"
        onClick={() => picker.current?.click()}
        className="flex size-control items-center justify-center rounded-md border border-ink-muted text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <Paperclip aria-hidden size={16} />
      </button>
      <label htmlFor={id} className="sr-only">
        {field.label ?? `Message ${conversationLabel(kind, channelName)}`}
      </label>
      <textarea
        ref={area}
        id={id}
        rows={2}
        value={value}
        placeholder={field.placeholder ?? `Message ${conversationLabel(kind, channelName)}`}
        onChange={(event) => {
          onDraftChange({ text: event.target.value, picks });
          track(event.target.value, event.target.selectionStart);
        }}
        onSelect={(event) => {
          const el = event.currentTarget;
          if (el.selectionStart === el.selectionEnd) track(el.value, el.selectionStart);
        }}
        onBlur={() => setQuery(null)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        aria-autocomplete="list"
        aria-controls={open && people.length > 0 ? listId : undefined}
        aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-invalid={limit.over || undefined}
        aria-describedby={limit.counter || error || files.busy ? hint : undefined}
        className="body min-h-input flex-1 resize-none rounded-md border border-ink-muted bg-surface p-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      <button
        type="submit"
        disabled={(!value.trim() && files.ready.length === 0) || limit.over || files.busy}
        className="h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
      >
        Send
      </button>
      {(limit.counter || error || files.busy) && (
        <p
          id={hint}
          aria-live="polite"
          className={`small w-full ${limit.over || error ? "text-danger" : "text-ink-muted"}`}
        >
          {error && <span>{error} </span>}
          {limit.counter}
          {files.busy && <span>Waiting for uploads…</span>}
        </p>
      )}
    </form>
  );
}

interface DisabledComposerProps {
  access: Exclude<ChannelAccess, { kind: "member" }>;
  /** "Join channel" or "Request to join" is being sent. */
  joining: boolean;
  error: string | null;
  onJoin: () => void;
  /** "Request to join" (AC-32). */
  onRequest?: () => void;
}

const PRIMARY =
  "flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const SECONDARY =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";

/**
 * Composer, disabled-with-reason (handoff §2): a reason, an optional detail line and at most one
 * action (AC-14 (1), (6)). Slice 7 (screens.md SCR-04 "Request states in detail"): "Request to
 * join" (AC-32), "Request pending" (disabled) and the declined state with the date the requester
 * may ask again (AC-33).
 */
export function DisabledComposer(props: DisabledComposerProps) {
  const { access, joining, error, onJoin, onRequest } = props;
  return (
    <div className="flex flex-wrap items-center justify-between gap-300 rounded-md border border-ink-muted p-300">
      <div>
        <p className="body-strong text-ink">{access.reason}</p>
        {(access.kind === "can-join" || access.kind === "request-pending") && access.detail && (
          <p className="small text-ink-muted">{access.detail}</p>
        )}
        {access.kind === "request-declined" && <DeclinedDetail retryAt={access.retryAt} />}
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
          className={PRIMARY}
        >
          Join channel
        </button>
      )}
      {access.kind === "can-request" && (
        <button
          type="button"
          onClick={onRequest}
          disabled={joining}
          aria-busy={joining}
          className={PRIMARY}
        >
          {joining && <Loader2 aria-hidden size={16} className="animate-spin" />}
          Request to join
        </button>
      )}
      {access.kind === "request-pending" && (
        <button type="button" disabled className={SECONDARY}>
          Request pending
        </button>
      )}
    </div>
  );
}

const noSubscribe = () => () => {};

/**
 * AC-33: "Your request wasn't approved. You can ask again on [date]." The date is in the viewer's
 * locale and time zone, so it's written in the browser only; the server's render (and the first
 * paint) says the first sentence alone.
 */
function DeclinedDetail({ retryAt }: { retryAt: number }) {
  const text = useSyncExternalStore(
    noSubscribe,
    () => declinedDetail(retryAt),
    () => "Your request wasn't approved.",
  );
  return <p className="small text-ink-muted">{text}</p>;
}
