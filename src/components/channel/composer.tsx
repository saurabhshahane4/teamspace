"use client";

import {
  Bold,
  ChevronDown,
  Code,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Paperclip,
  SquareCode,
  Strikethrough,
  TextQuote,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { TimeMenu } from "@/components/timers/time-menu";
import { useToast } from "@/components/toast/toast-provider";
import { declinedDetail, type ChannelAccess } from "@/lib/channels/access";
import { conversationLabel } from "@/lib/channels/label";
import type { ChannelKind } from "@/lib/contracts/channels";
import type { Attachment } from "@/lib/contracts/files";
import type { ErrorBody } from "@/lib/contracts/errors";
import {
  emojiQuery,
  insertAt,
  insertEmoji,
  loadEmoji,
  matchEmoji,
  type EmojiEntry,
  type EmojiQuery,
} from "@/lib/emoji/shortcodes";
import { useAttachments } from "@/lib/files/use-attachments";
import {
  encodeMentions,
  insertMention,
  mentionQuery,
  type MentionQuery,
} from "@/lib/messages/compose";
import type { Draft } from "@/lib/drafts/store";
import { composerLimit } from "@/lib/messages/limit";
import {
  applyFormat,
  FORMAT_LABELS,
  FORMATS,
  formatShortcut,
  type Format,
} from "@/lib/messages/toolbar";
import { useSupabase } from "@/lib/realtime/provider";
import { describeTime, schedulePresets } from "@/lib/timers/presets";
import { useViewerTimeZone } from "@/lib/timers/zone";
import { enterSends, matches, TOUCH_QUERY } from "@/lib/device/pointer";
import { EmojiPicker } from "./emoji-picker";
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
  /** The thread a scheduled reply goes to (AC-93); absent in a channel or conversation. */
  parentId?: string | null;
}

interface Candidate {
  id: string;
  display_name: string;
  avatar_color: number;
}

/** AC-91: the toolbar's buttons, with their shortcuts where they have one. */
const TOOLS: Record<Format, { icon: LucideIcon; keys?: string }> = {
  bold: { icon: Bold, keys: "Control+B Meta+B" },
  italic: { icon: Italic, keys: "Control+I Meta+I" },
  strike: { icon: Strikethrough, keys: "Control+Shift+X Meta+Shift+X" },
  code: { icon: Code },
  bullets: { icon: List },
  numbers: { icon: ListOrdered },
  quote: { icon: TextQuote },
  codeblock: { icon: SquareCode },
};

const SHORTCUT_HINT: Partial<Record<Format, string>> = {
  bold: "Ctrl/⌘+B",
  italic: "Ctrl/⌘+I",
  strike: "Ctrl/⌘+Shift+X",
};

/** What a refused schedule request says (docs/api.md §2 codes; SCR-04 "Schedule refused"). */
function scheduleError(code: string | undefined): string {
  switch (code) {
    case "not_a_member":
    case "channel_not_found":
      return "You can't post here.";
    case "message_too_long":
      return "Messages can be up to 4,000 characters.";
    case "limit_reached":
      return "You can have up to 100 scheduled messages. Send or delete one first.";
    case "validation_failed":
      return "Choose a time in the future, within 120 days.";
    case "invalid_parent":
      return "You can't reply to that message.";
    default:
      return "Couldn't schedule. Try again.";
  }
}

/**
 * Message composer (handoff §2 Composer, full). Enter sends; Shift+Enter adds a new line. From
 * 3,500 characters a counter shows; above 4,000 Send is disabled and Enter is blocked (AC-41). The
 * counter counts the stored body, mention tokens included (Q-S5-7). Typing "@" opens the
 * MentionMenu (AC-22): channel members only, from `mention_candidates` under RLS (AC-21).
 *
 * Slice 19: a formatting toolbar (AC-91; one tab stop, ←/→ inside it) and Ctrl/⌘+B, I, Shift+X;
 * an emoji picker and `:shortcode` suggestions (AC-92); and a menu beside Send that schedules the
 * message (AC-93). Every change goes through `onDraftChange`, so drafts keep working (AC-62).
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
    parentId = null,
    ...field
  } = props;
  const supabase = useSupabase();
  const files = useAttachments(channelId);
  const zone = useViewerTimeZone();
  const toast = useToast();
  const workspaceId = useParams<{ workspaceId?: string }>()?.workspaceId ?? null;
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { text: value, picks } = draft;
  const area = useRef<HTMLTextAreaElement>(null);
  const selectAfter = useRef<{ start: number; end: number } | null>(null);
  const [query, setQuery] = useState<MentionQuery | null>(null);
  const [results, setResults] = useState<{
    prefix: string;
    people: Candidate[];
  } | null>(null);
  const [active, setActive] = useState(0);
  const [emojiQ, setEmojiQ] = useState<EmojiQuery | null>(null);
  const [emojiList, setEmojiList] = useState<EmojiEntry[] | null>(null);
  const [emojiActive, setEmojiActive] = useState(0);
  const [tool, setTool] = useState(0);
  // AC-106: below `tablet` the formatting toolbar is folded behind "Aa" until opened.
  const [formatting, setFormatting] = useState(false);
  const [scheduled, setScheduled] = useState<Date | null>(null);
  const stored = encodeMentions(value, picks);
  const limit = composerLimit(stored);
  const id = field.id ?? "composer";
  const hint = `${id}-limit`;
  const toolbarId = `${id}-formatting`;
  const listId = `${id}-mentions`;
  const emojiListId = `${id}-emoji`;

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

  // AC-92: the emoji list is loaded the first time a shortcode is typed (its own chunk).
  const wantEmoji = emojiQ !== null && emojiList === null;
  useEffect(() => {
    if (!wantEmoji) return;
    let cancelled = false;
    loadEmoji().then(
      (list) => !cancelled && setEmojiList(list),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [wantEmoji]);

  useEffect(() => {
    const el = area.current;
    if (el && selectAfter.current !== null) {
      el.setSelectionRange(selectAfter.current.start, selectAfter.current.end);
      selectAfter.current = null;
    }
  });

  const people = query && results?.prefix === query.prefix ? results.people : null;
  const open = people !== null;
  const emojis = !open && emojiQ && emojiList ? matchEmoji(emojiList, emojiQ.query, 8) : null;
  const emojiOpen = emojis !== null && emojis.length > 0;

  function track(text: string, caret: number | null) {
    const mention = caret === null ? null : mentionQuery(text, caret);
    setQuery(mention);
    const next = caret === null || mention ? null : emojiQuery(text, caret);
    if (next?.query !== emojiQ?.query) setEmojiActive(0);
    setEmojiQ(next);
  }

  /** Replaces the text and puts the selection where it belongs after the next render. */
  function replaceText(text: string, start: number, end = start) {
    selectAfter.current = { start, end };
    onDraftChange({ text, picks });
    setScheduled(null);
  }

  function pick(person: Candidate) {
    const el = area.current;
    if (!query || !el) return;
    const next = insertMention(value, query, el.selectionStart, person.display_name);
    selectAfter.current = { start: next.caret, end: next.caret };
    setQuery(null);
    onDraftChange({
      text: next.value,
      picks: [
        ...picks.filter((existing) => existing.id !== person.id),
        { id: person.id, name: person.display_name },
      ],
    });
  }

  /** AC-92: Enter or Tab on a suggestion puts the emoji in place of `:query`. */
  function pickEmoji(entry: EmojiEntry) {
    const el = area.current;
    if (!emojiQ || !el) return;
    const next = insertEmoji(value, emojiQ, el.selectionStart, entry.emoji);
    setEmojiQ(null);
    replaceText(next.value, next.caret);
  }

  /** AC-92: the picker inserts at the selection and gives focus back to the text area. */
  function insertPicked(emoji: string) {
    const el = area.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = insertAt(value, start, end, emoji);
    replaceText(next.value, next.caret);
    el?.focus();
  }

  /** AC-91: a toolbar button or shortcut, applied to the text area's selection. */
  function format(which: Format) {
    const el = area.current;
    if (!el) return;
    const next = applyFormat({ value, start: el.selectionStart, end: el.selectionEnd }, which);
    replaceText(next.value, next.start, next.end);
    el.focus();
  }

  function send() {
    const text = value.trim();
    if ((!text && files.ready.length === 0) || limit.over || files.busy) return;
    onSend(encodeMentions(text, picks), files.ready);
    files.clear();
    setQuery(null);
    setEmojiQ(null);
    setScheduled(null);
  }

  /** AC-93: schedules the text for `at`; resolves to an error to show, or null when done. */
  async function schedule(at: Date): Promise<string | null> {
    const text = value.trim();
    if (!text) return "Write a message first.";
    let created: string | null = null;
    try {
      const response = await fetch("/api/scheduled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          channelId,
          ...(parentId ? { parentId } : {}),
          body: encodeMentions(text, picks),
          sendAt: at.toISOString(),
          requestId: crypto.randomUUID(),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as ErrorBody | null;
        return scheduleError(body?.error.code);
      }
      created = ((await response.json().catch(() => null)) as { id?: string } | null)?.id ?? null;
    } catch {
      return "Couldn't schedule. Try again.";
    }
    const draft = { text: value, picks };
    onDraftChange({ text: "", picks: [] });
    setQuery(null);
    setEmojiQ(null);
    setScheduled(at);
    area.current?.focus();
    // AC-100: "Message scheduled for …", with Undo: delete it and put the text back.
    toast.show({
      id: "scheduled",
      message: `Message scheduled for ${describeTime(at, zone)}`,
      action: created
        ? {
            label: "Undo",
            run: () =>
              void fetch(`/api/scheduled/${created}`, { method: "DELETE" })
                .then((response) => {
                  if (!response.ok) throw new Error(String(response.status));
                  setScheduled(null);
                  onDraftChange(draft);
                  area.current?.focus();
                })
                .catch(() =>
                  toast.show({
                    id: "scheduled",
                    message: "Couldn't undo. See scheduled messages.",
                    tone: "error",
                  }),
                ),
          }
        : undefined,
    });
    return null;
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((open || emojiOpen) && event.key === "Escape") {
      event.preventDefault();
      setQuery(null);
      setEmojiQ(null);
      return;
    }
    if (emojiOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setEmojiActive((current) => (current + step + emojis.length) % emojis.length);
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.nativeEvent.isComposing) {
        event.preventDefault();
        pickEmoji(emojis[Math.min(emojiActive, emojis.length - 1)]);
        return;
      }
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
    // AC-91: Ctrl/⌘+B, Ctrl/⌘+I, Ctrl/⌘+Shift+X.
    const shortcut = event.nativeEvent.isComposing ? null : formatShortcut(event);
    if (shortcut) {
      event.preventDefault();
      format(shortcut);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      // AC-106 (MR-4): on a touch screen Enter makes a new line (the default) and Send sends;
      // Ctrl/⌘+Enter sends everywhere.
      const ctrlOrMeta = event.ctrlKey || event.metaKey;
      if (!enterSends({ coarse: matches(TOUCH_QUERY), ctrlOrMeta })) return;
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

  /** AC-91: the toolbar is one tab stop; ←/→, Home and End move inside it (WAI-ARIA toolbar). */
  function onToolbarKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = {
      ArrowRight: tool + 1,
      ArrowLeft: tool - 1,
      Home: 0,
      End: FORMATS.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + FORMATS.length) % FORMATS.length;
    setTool(next);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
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
  const emojiOptionId = (index: number) => `${emojiListId}-${index}`;
  const activeIndex = people && people.length > 0 ? Math.min(active, people.length - 1) : -1;
  const emojiIndex = emojiOpen ? Math.min(emojiActive, emojis.length - 1) : -1;
  const canSend = (value.trim() !== "" || files.ready.length > 0) && !limit.over && !files.busy;
  // AC-93 (Q-S19-4): text only; files can't be scheduled.
  const scheduleBlocked =
    files.items.length > 0
      ? "Files can't be scheduled. Send them now, or remove them to schedule the text."
      : null;
  const canSchedule = value.trim() !== "" && !limit.over && scheduleBlocked === null;

  return (
    <form
      className={
        // AC-106: below `tablet` the text area takes the first row and the buttons sit under it;
        // the bottom keeps clear of the home indicator (AC-109).
        "relative flex flex-wrap items-end gap-200 rounded-md max-tablet:items-center max-tablet:pb-safe " +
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
        <div className="absolute bottom-full left-0 z-10 mb-100 w-full max-w-sm rounded-md border border-ink-muted bg-surface p-100 shadow-modal max-tablet:max-h-[40dvh] max-tablet:max-w-none max-tablet:overflow-y-auto">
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
      {emojiOpen && (
        // AC-92: the shortcode suggestions, as the mention menu (the text area keeps focus).
        <div className="absolute bottom-full left-0 z-10 mb-100 w-full max-w-sm rounded-md border border-ink-muted bg-surface p-100 shadow-modal max-tablet:max-h-[40dvh] max-tablet:max-w-none max-tablet:overflow-y-auto">
          <ul id={emojiListId} role="listbox" aria-label="Emoji suggestions">
            {emojis.map((entry, index) => (
              <li
                key={entry.emoji}
                id={emojiOptionId(index)}
                role="option"
                aria-selected={index === emojiIndex}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pickEmoji(entry);
                }}
                className="flex h-row cursor-pointer items-center gap-200 rounded-sm px-200 body text-ink aria-selected:bg-accent aria-selected:text-on-accent"
              >
                <span aria-hidden>{entry.emoji}</span>
                <span>:{entry.names[0]}:</span>
                <span className="sr-only">{entry.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p role="status" className="sr-only">
        {emojiOpen ? `${emojis.length} emoji suggestions` : ""}
      </p>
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
      <div className="flex w-full flex-wrap items-center gap-050 max-tablet:contents">
        {/* AC-106: below `tablet` the toolbar folds behind "Aa"; its shortcuts still work. */}
        <button
          type="button"
          aria-label="Formatting options"
          aria-expanded={formatting}
          aria-controls={toolbarId}
          onMouseDown={(event) => event.preventDefault()} // keep the text area's selection
          onClick={() => setFormatting((value) => !value)}
          className="body-strong flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink aria-expanded:bg-ink-muted/15 aria-expanded:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus max-tablet:order-3 tablet:hidden"
        >
          <span aria-hidden>Aa</span>
        </button>
        <div
          id={toolbarId}
          role="toolbar"
          aria-label="Formatting"
          aria-controls={id}
          onKeyDown={onToolbarKeyDown}
          className={`flex flex-wrap items-center gap-050 max-tablet:order-2 max-tablet:basis-full ${formatting ? "" : "max-tablet:hidden"}`}
        >
          {FORMATS.map((which, index) => {
            const { icon: Icon, keys } = TOOLS[which];
            const tip = SHORTCUT_HINT[which];
            return (
              <button
                key={which}
                type="button"
                tabIndex={index === tool ? 0 : -1}
                aria-label={FORMAT_LABELS[which]}
                aria-keyshortcuts={keys}
                title={tip ? `${FORMAT_LABELS[which]} (${tip})` : FORMAT_LABELS[which]}
                onMouseDown={(event) => event.preventDefault()} // keep the text area's selection
                onFocus={() => setTool(index)}
                onClick={() => format(which)}
                className="flex size-control-sm items-center justify-center rounded-md text-ink-muted hover:bg-sidebar-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                <Icon aria-hidden size={14} />
              </button>
            );
          })}
        </div>
        <span className="flex max-tablet:order-3">
          <EmojiPicker onPick={insertPicked} />
        </span>
      </div>
      <button
        type="button"
        aria-label="Attach files"
        onClick={() => picker.current?.click()}
        className="flex size-control items-center justify-center rounded-md border border-ink-muted text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus max-tablet:order-3"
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
          setScheduled(null);
        }}
        onSelect={(event) => {
          const el = event.currentTarget;
          if (el.selectionStart === el.selectionEnd) track(el.value, el.selectionStart);
        }}
        onBlur={() => {
          setQuery(null);
          setEmojiQ(null);
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        aria-autocomplete="list"
        aria-controls={open && people.length > 0 ? listId : emojiOpen ? emojiListId : undefined}
        aria-activedescendant={
          activeIndex >= 0
            ? optionId(activeIndex)
            : emojiIndex >= 0
              ? emojiOptionId(emojiIndex)
              : undefined
        }
        aria-invalid={limit.over || undefined}
        aria-describedby={limit.counter || error || files.busy ? hint : undefined}
        data-composer-input
        className="body min-h-input flex-1 resize-none rounded-md border border-ink-muted bg-surface p-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus max-tablet:order-1 max-tablet:basis-full"
      />
      <span className="flex items-stretch max-tablet:order-3 max-tablet:ml-auto">
        <button
          type="submit"
          disabled={!canSend}
          className="h-control rounded-l-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
        >
          Send
        </button>
        {/* AC-93: the send button's menu. */}
        <TimeMenu
          label="Schedule message"
          heading="Schedule message"
          presets={schedulePresets}
          zone={zone}
          submitLabel="Schedule"
          onPick={schedule}
          disabled={!canSchedule}
          disabledReason={scheduleBlocked ?? "Write a message to schedule it."}
          upward
          triggerClassName="flex h-control items-center rounded-r-md border-l border-on-accent/40 bg-accent px-150 text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
        >
          <ChevronDown aria-hidden size={16} />
        </TimeMenu>
      </span>
      {scheduled && (
        <p role="status" className="small w-full text-ink-muted max-tablet:order-4">
          Scheduled for {describeTime(scheduled, zone)}.{" "}
          {workspaceId && (
            <Link
              href={`/w/${workspaceId}/scheduled`}
              className="text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              See scheduled messages
            </Link>
          )}
        </p>
      )}
      {(limit.counter || error || files.busy) && (
        <p
          id={hint}
          aria-live="polite"
          className={`small w-full max-tablet:order-4 ${limit.over || error ? "text-danger" : "text-ink-muted"}`}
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
