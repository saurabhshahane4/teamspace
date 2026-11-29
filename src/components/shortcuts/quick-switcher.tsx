"use client";

import { Hash, Lock, User, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";
import { readDms } from "@/lib/sidebar/read";

interface Entry {
  id: string;
  name: string;
  visibility: "public" | "private";
  /** A direct message is listed by its people's names (Q-S9-16). */
  kind: "channel" | "dm" | "group_dm";
}

/**
 * Ctrl/⌘+K (AC-63, docs/plans/slice-8.md Q-S8-9): a minimal switcher over the channels and direct
 * messages in the caller's sidebar. They come from `sidebar_state` and `dm_state` under RLS, so a
 * private channel the caller isn't in never appears (AC-07), nor a conversation they aren't part
 * of (AC-45). Slice 10 (AC-50) replaces the source with search over direct messages, people and
 * public channels. A combobox with a listbox: type to filter, ↑/↓ move, Enter opens.
 */
export function QuickSwitcher({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [channels, setChannels] = useState<Entry[] | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      input.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Read the list when the switcher opens, so it matches the sidebar the caller has right now.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const supabase = getBrowserClient();
    void Promise.all([
      supabase.rpc("sidebar_state", { ws: workspaceId }),
      readDms(supabase, workspaceId),
    ]).then(([channelRows, dms]) => {
      if (cancelled) return;
      setChannels([
        ...(channelRows.data ?? []).map((row): Entry => ({
          id: row.id,
          name: row.name,
          visibility: row.visibility,
          kind: "channel",
        })),
        ...dms.map((dm): Entry => ({
          id: dm.id,
          name: dm.title,
          visibility: "private",
          kind: dm.kind,
        })),
      ]);
    });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId]);

  const needle = query.trim().toLowerCase();
  const shown = (channels ?? []).filter((channel) => channel.name.toLowerCase().includes(needle));
  const current = Math.min(active, Math.max(shown.length - 1, 0));

  function close() {
    setQuery("");
    setActive(0);
    onClose();
  }

  function go(entry: Entry | undefined) {
    if (!entry) return;
    close();
    router.push(`/w/${workspaceId}/c/${entry.id}`);
  }

  return (
    <dialog
      ref={dialog}
      data-quick-switcher
      aria-labelledby="switcher-title"
      onClose={close}
      className="m-auto mt-[15vh] w-full max-w-md rounded-lg bg-surface p-400 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <h2 id="switcher-title" className="title">
        Switch channel
      </h2>
      <input
        ref={input}
        role="combobox"
        aria-label="Go to a channel"
        aria-expanded={shown.length > 0}
        aria-controls="switcher-list"
        aria-activedescendant={shown.length > 0 ? `switcher-option-${current}` : undefined}
        autoComplete="off"
        value={query}
        placeholder="Type a channel name"
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (shown.length > 0)
              setActive(
                (event.key === "ArrowDown" ? current + 1 : current - 1 + shown.length) %
                  shown.length,
              );
          } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            go(shown[current]);
          }
        }}
        className="body mt-300 h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      {channels === null ? (
        <p role="status" className="small mt-200 text-ink-muted">
          Loading channels
        </p>
      ) : shown.length === 0 ? (
        <p role="status" className="small mt-200 text-ink-muted">
          No channels match
        </p>
      ) : (
        <ul
          id="switcher-list"
          role="listbox"
          aria-label="Channels"
          className="mt-200 max-h-80 overflow-y-auto"
        >
          {shown.map((channel, index) => (
            <li
              key={channel.id}
              id={`switcher-option-${index}`}
              role="option"
              aria-selected={index === current}
              onMouseDown={(event) => {
                event.preventDefault(); // keep focus in the field
                go(channel);
              }}
              className="flex h-row cursor-pointer items-center gap-150 rounded-sm px-200 body text-ink aria-selected:bg-accent aria-selected:text-on-accent"
            >
              {channel.kind === "dm" ? (
                <User aria-hidden size={14} className="shrink-0" />
              ) : channel.kind === "group_dm" ? (
                <Users aria-hidden size={14} className="shrink-0" />
              ) : channel.visibility === "private" ? (
                <Lock aria-hidden size={14} className="shrink-0" />
              ) : (
                <Hash aria-hidden size={14} className="shrink-0" />
              )}
              <span className="truncate">{channel.name}</span>
              {channel.kind === "channel" && channel.visibility === "private" && (
                <span className="sr-only">(private)</span>
              )}
              {channel.kind !== "channel" && <span className="sr-only">(direct message)</span>}
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}
