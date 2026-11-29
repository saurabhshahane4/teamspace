"use client";

import { Bookmark, Loader2, User, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/channel/message-list";
import { activityHref } from "@/lib/activity/href";
import { useSupabase } from "@/lib/realtime/provider";
import { useSaved } from "@/lib/saved/provider";
import { readSaved, type SavedCursor, type SavedItem, type SavedPage } from "@/lib/saved/read";

const SECONDARY =
  "flex h-control items-center justify-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface SavedScreenProps {
  workspaceId: string;
  viewerId: string;
  /** The first page, read on the server as the signed-in person; null when it couldn't be read. */
  initial: SavedPage | null;
  initialFailed: boolean;
}

/**
 * SCR-16 · Saved items (AC-61; docs/screens.md SCR-16). The person's private list, newest saved
 * first. It is read under their RLS, so a message they can no longer read is absent, and it reads
 * again whenever the layout's saved ids change (saved or removed anywhere, access lost). Text is
 * plain: React text nodes only (security rule 7).
 */
export function SavedScreen({ workspaceId, viewerId, initial, initialFailed }: SavedScreenProps) {
  const supabase = useSupabase();
  const saved = useSaved();
  const [items, setItems] = useState<SavedItem[]>(initial?.items ?? []);
  const [next, setNext] = useState<SavedCursor | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(initialFailed);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const page = await readSaved(supabase, workspaceId, viewerId);
      if (request !== latest.current) return;
      setItems(page.items);
      setNext(page.next);
      setFailed(false);
    } catch {
      if (request === latest.current) setFailed(true);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [supabase, workspaceId, viewerId]);

  // The saved ids moved (a save or removal here or in another tab, a membership change): read again.
  const version = saved?.version ?? 0;
  const seen = useRef(version);
  useEffect(() => {
    if (version === seen.current) return;
    seen.current = version;
    void reload();
  }, [version, reload]);

  async function showMore() {
    if (!next) return;
    setLoading(true);
    try {
      const page = await readSaved(supabase, workspaceId, viewerId, next);
      setItems((current) => [...current, ...page.items]);
      setNext(page.next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  async function remove(item: SavedItem) {
    setItems((current) => current.filter((other) => other.id !== item.id));
    const outcome = await saved?.set(item.id, false);
    if (outcome === "failed") void reload();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-400 p-400">
        <h1 className="title flex items-center gap-100">
          <Bookmark aria-hidden size={16} />
          Saved
        </h1>

        {failed && (
          <div className="flex flex-wrap items-center gap-200">
            <p role="alert" className="body text-danger">
              Couldn&apos;t load saved messages. Try again.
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

        {items.length === 0 && loading && !failed && (
          <ol
            aria-busy="true"
            aria-label="Loading saved messages"
            className="flex flex-col gap-200"
          >
            {[0, 1, 2].map((n) => (
              <li key={n} className="h-12 animate-pulse rounded-md bg-sidebar-hover" />
            ))}
          </ol>
        )}

        {items.length === 0 && !loading && !failed && (
          <div className="flex flex-col gap-100 py-600 text-center">
            <p className="body-strong">Nothing saved yet.</p>
            <p className="body text-ink-muted">
              Use the bookmark on a message to keep it here. Only you can see this list.
            </p>
          </div>
        )}

        {items.length > 0 && (
          <ol aria-label="Saved messages" className="flex flex-col divide-y divide-ink-muted/30">
            {items.map((item) => (
              <li key={item.id}>
                <SavedRow
                  workspaceId={workspaceId}
                  item={item}
                  onRemove={() => void remove(item)}
                />
              </li>
            ))}
          </ol>
        )}

        {next && (
          <button
            type="button"
            className={`${SECONDARY} self-start`}
            disabled={loading}
            onClick={() => void showMore()}
          >
            {loading && <Loader2 aria-hidden size={16} className="animate-spin" />}
            Show more
          </button>
        )}
      </div>
    </div>
  );
}

function SavedRow({
  workspaceId,
  item,
  onRemove,
}: {
  workspaceId: string;
  item: SavedItem;
  onRemove: () => void;
}) {
  const conversation = item.channel.kind !== "channel";
  const where = conversation ? item.channel.label : `#${item.channel.label}`;
  const Icon = item.channel.kind === "group_dm" ? Users : item.channel.kind === "dm" ? User : null;
  return (
    <div data-saved-item className="flex items-start gap-300 px-200 py-300">
      <Avatar
        name={item.author?.displayName ?? "?"}
        color={item.author?.avatarColor ?? 1}
        person={item.author?.id}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-050">
        <p className="flex flex-wrap items-baseline gap-x-200 gap-y-0">
          <span className="body-strong">{item.author?.displayName ?? "Someone"}</span>
          <span className="small flex items-center gap-050 text-ink-muted">
            {Icon && <Icon aria-hidden size={12} />}
            {where}
          </span>
          <time dateTime={item.createdAt} suppressHydrationWarning className="small text-ink-muted">
            {new Date(item.createdAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </p>
        <p className="body line-clamp-3 break-words">{item.excerpt}</p>
        <div className="flex items-center gap-200">
          <Link
            href={activityHref(workspaceId, {
              channelId: item.channelId,
              id: item.id,
              parentId: item.parentId,
            })}
            className="small rounded-sm text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            Go to message
          </Link>
          <button
            type="button"
            onClick={onRemove}
            className="small rounded-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            Remove from saved
          </button>
        </div>
      </div>
    </div>
  );
}
