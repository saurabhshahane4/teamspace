"use client";

import { FileText, Loader2, RotateCcw, X } from "lucide-react";
import { formatSize } from "@/lib/files/limits";
import type { PendingFile } from "@/lib/files/use-attachments";

const BUTTON =
  "flex size-control shrink-0 items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * The files waiting to be sent, above the text area (screens.md SCR-04 "Attaching", AC-55): a
 * thumbnail or icon, the name, the size, a progress bar while uploading, and Remove (and Retry
 * for a file that didn't upload). Names render as text, never as markup.
 */
export function PendingFiles({
  items,
  onRemove,
  onRetry,
}: {
  items: PendingFile[];
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul aria-label="Files to send" className="flex w-full flex-col gap-100">
      {items.map((item) => (
        <li
          key={item.key}
          className="flex items-center gap-200 rounded-md border border-ink-muted bg-surface px-200 py-100"
        >
          {item.previewUrl ? (
            // A local preview of the file the person chose, before it is sent.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.previewUrl}
              alt=""
              className="size-10 shrink-0 rounded-sm object-cover"
            />
          ) : (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-sm text-ink-muted">
              <FileText aria-hidden size={20} />
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="body-strong truncate" title={item.name}>
              {item.name}
            </span>
            <span className="small text-ink-muted">
              {formatSize(item.size)}
              {item.status === "failed" && (
                <span className="text-danger"> · Couldn&apos;t upload</span>
              )}
            </span>
            {(item.status === "uploading" || item.status === "queued") && (
              <progress
                aria-label={`Uploading ${item.name}`}
                value={item.progress}
                max={100}
                className="h-1 w-full accent-[var(--accent)]"
              />
            )}
          </div>
          {item.status === "uploading" && (
            <Loader2 aria-hidden size={16} className="shrink-0 animate-spin text-ink-muted" />
          )}
          {item.status === "failed" && (
            <button
              type="button"
              aria-label={`Retry ${item.name}`}
              onClick={() => onRetry(item.key)}
              className={BUTTON}
            >
              <RotateCcw aria-hidden size={16} />
            </button>
          )}
          <button
            type="button"
            aria-label={`Remove ${item.name}`}
            onClick={() => onRemove(item.key)}
            className={BUTTON}
          >
            <X aria-hidden size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
