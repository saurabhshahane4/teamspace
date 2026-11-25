"use client";

import type { KeyboardEvent } from "react";
import type { ChannelAccess } from "@/lib/channels/access";

interface ComposerProps {
  channelName: string;
  /** The draft lives with the channel screen, so unsent text survives a 403 (ADR-0004). */
  value: string;
  onChange: (value: string) => void;
  onSend: (body: string) => void;
}

/** Message composer (handoff §2 Composer, full). Enter sends; Shift+Enter adds a new line. */
export function Composer({ channelName, value, onChange, onSend }: ComposerProps) {
  function send() {
    const text = value.trim();
    if (!text) return;
    onSend(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  return (
    <form
      className="flex items-end gap-200"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label htmlFor="composer" className="sr-only">
        Message #{channelName}
      </label>
      <textarea
        id="composer"
        rows={2}
        value={value}
        placeholder={`Message #${channelName}`}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="body min-h-input flex-1 resize-none rounded-md border border-ink-muted bg-surface p-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      <button
        type="submit"
        disabled={!value.trim()}
        className="h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
      >
        Send
      </button>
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
