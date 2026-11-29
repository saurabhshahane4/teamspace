"use client";

import { Pin, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { activityHref } from "@/lib/activity/href";
import { plainText } from "@/lib/activity/plain";
import type { Message } from "@/lib/contracts/messages";
import { mentionIds } from "@/lib/messages/parts";
import { messagesByIds } from "@/lib/messages/read";
import { useSupabase } from "@/lib/realtime/provider";

type Entry = { message: Message; excerpt: string };
type Loaded = { state: "loading" } | { state: "error" } | { state: "ready"; entries: Entry[] };

const BUTTON =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * SCR-04 · Pinned messages (AC-60; docs/plans/slice-13.md Q-S13-12): a modal dialog, a full-screen
 * sheet below `tablet`, listing the conversation's pins newest pin first. The messages are read as
 * the caller, so a pin whose message can't be read isn't listed; text is plain (security rule 7).
 * `ids` follows `pin.changed`, so the open list updates live.
 */
export function PinsDialog({
  workspaceId,
  channelId,
  viewerId,
  ids,
  open,
  canUnpin,
  onUnpin,
  onClose,
}: {
  workspaceId: string;
  channelId: string;
  viewerId: string;
  /** Pinned message ids, newest pin first. */
  ids: string[];
  open: boolean;
  canUnpin: boolean;
  onUnpin: (messageId: string) => void;
  onClose: () => void;
}) {
  const supabase = useSupabase();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const key = ids.join(",");

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const found = await messagesByIds(supabase, workspaceId, ids, viewerId);
      const wanted = new Set<string>();
      for (const message of found)
        for (const mention of mentionIds(message.body)) wanted.add(mention);
      const names = new Map<string, string>();
      if (wanted.size > 0) {
        const { data } = await supabase
          .from("profile")
          .select("id, display_name")
          .in("id", [...wanted]);
        for (const person of data ?? []) names.set(person.id, person.display_name);
      }
      if (cancelled) return;
      const byId = new Map(found.map((message) => [message.id, message]));
      setLoaded({
        state: "ready",
        entries: ids.flatMap((messageId) => {
          const message = byId.get(messageId);
          if (!message || message.deleted) return [];
          const excerpt =
            plainText(message.body, names, 240) ||
            (message.attachments.length > 0 ? "Sent a file" : "");
          return [{ message, excerpt }];
        }),
      });
    })().catch(() => {
      if (!cancelled) setLoaded({ state: "error" });
    });
    return () => {
      cancelled = true;
    };
    // `key` stands for `ids`: a new array with the same ids doesn't read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key, supabase, workspaceId, viewerId]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="m-0 h-full max-h-none w-full max-w-none bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-auto tablet:max-h-[80vh] tablet:max-w-lg tablet:overflow-y-auto tablet:rounded-lg tablet:shadow-modal"
    >
      <div className="flex flex-col gap-400">
        <div className="flex items-center justify-between gap-200">
          <h2 id={`${id}-title`} className="title flex items-center gap-100">
            <Pin aria-hidden size={16} />
            Pinned messages
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <X aria-hidden size={16} />
          </button>
        </div>

        {loaded.state === "error" && (
          <p role="alert" className="body text-danger">
            Couldn&apos;t load pinned messages. Close this and try again.
          </p>
        )}
        {loaded.state === "loading" && ids.length > 0 && (
          <p role="status" className="body text-ink-muted">
            Loading pinned messages
          </p>
        )}
        {(loaded.state === "ready" && loaded.entries.length === 0) || ids.length === 0 ? (
          <p className="body text-ink-muted">Nothing is pinned yet. Use the pin on a message.</p>
        ) : null}
        {loaded.state === "ready" && loaded.entries.length > 0 && ids.length > 0 && (
          <ul aria-label="Pinned messages" className="flex flex-col divide-y divide-ink-muted/30">
            {loaded.entries.map(({ message, excerpt }) => (
              <li
                key={message.id}
                data-pinned-message={message.id}
                className="flex flex-col gap-100 py-300"
              >
                <div className="flex items-baseline gap-200">
                  <span className="body-strong truncate">{message.author.displayName}</span>
                  <time
                    dateTime={message.createdAt}
                    className="small text-ink-muted"
                    suppressHydrationWarning
                  >
                    {new Date(message.createdAt).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </div>
                <p className="body line-clamp-4 break-words">{excerpt}</p>
                <div className="flex items-center gap-200">
                  <Link
                    href={activityHref(workspaceId, {
                      channelId,
                      id: message.id,
                      parentId: message.parentId,
                    })}
                    onClick={onClose}
                    className="small rounded-sm text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                  >
                    Go to message
                  </Link>
                  {canUnpin && (
                    <button
                      type="button"
                      className={`${BUTTON} ml-auto`}
                      onClick={() => onUnpin(message.id)}
                    >
                      Unpin
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
