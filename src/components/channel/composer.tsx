"use client";

import { useState, type KeyboardEvent } from "react";

interface ComposerProps {
  channelName: string;
  onSend: (body: string) => void;
}

/** Message composer (handoff §2 Composer, full). Enter sends; Shift+Enter adds a new line. */
export function Composer({ channelName, onSend }: ComposerProps) {
  const [body, setBody] = useState("");

  function send() {
    const text = body.trim();
    if (!text) return;
    onSend(text);
    setBody("");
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
        value={body}
        placeholder={`Message #${channelName}`}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        className="body min-h-input flex-1 resize-none rounded-md border border-ink-muted bg-surface p-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      <button
        type="submit"
        disabled={!body.trim()}
        className="h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
      >
        Send
      </button>
    </form>
  );
}
