"use client";

import { Download, FileText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { attachmentHref, type Attachment } from "@/lib/contracts/files";
import { formatSize } from "@/lib/files/limits";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * The files on a message (AC-56, screens.md SCR-04 "With files"): images as previews that open
 * full size, other files as cards with name, size and a download link. Every file is reached
 * through `/api/attachments/:id/content`, which checks access and redirects to a five-minute
 * link, so a preview that outlives its link simply asks again (AC-57). A message still being sent
 * has no readable files yet: its files are listed by name only.
 */
export function AttachmentList({
  files,
  sending = false,
}: {
  files: Attachment[];
  sending?: boolean;
}) {
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  if (files.length === 0) return null;
  const fail = (id: string) => setBroken((current) => new Set(current).add(id));

  return (
    <>
      <ul aria-label="Files" className="flex flex-wrap items-start gap-200">
        {files.map((file) => (
          <li key={file.id}>
            {sending ? (
              <FileCard file={file} sending />
            ) : file.kind === "image" && !broken.has(file.id) ? (
              <button
                type="button"
                aria-label={`Open ${file.name}`}
                onClick={() => setViewing(file)}
                className={`block overflow-hidden rounded-md border border-ink-muted ${FOCUS}`}
              >
                {/* The file is served by our own route (a redirect to a short-lived link). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={attachmentHref(file.id)}
                  alt=""
                  loading="lazy"
                  onError={() => fail(file.id)}
                  className="block max-h-60 max-w-80 object-contain"
                />
              </button>
            ) : (
              <FileCard file={file} unavailable={broken.has(file.id)} />
            )}
          </li>
        ))}
      </ul>
      {viewing && <ImageViewer file={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function FileCard({
  file,
  unavailable = false,
  sending = false,
}: {
  file: Attachment;
  unavailable?: boolean;
  sending?: boolean;
}) {
  return (
    <div className="flex max-w-80 items-center gap-200 rounded-md border border-ink-muted bg-surface px-200 py-100">
      <FileText aria-hidden size={20} className="shrink-0 text-ink-muted" />
      <div className="flex min-w-0 flex-col">
        <span className="body-strong truncate" title={file.name}>
          {file.name}
        </span>
        <span className="small text-ink-muted">
          {unavailable ? "Can't load this file." : formatSize(file.size)}
        </span>
      </div>
      {!unavailable && !sending && (
        <a
          href={attachmentHref(file.id)}
          download={file.name}
          aria-label={`Download ${file.name}`}
          className={`flex size-control shrink-0 items-center justify-center rounded-md text-ink-muted hover:text-ink ${FOCUS}`}
        >
          <Download aria-hidden size={16} />
        </a>
      )}
    </div>
  );
}

/** A modal dialog, as the Delete confirm is (SCR-04): focus stays inside, Esc closes, focus returns. */
function ImageViewer({ file, onClose }: { file: Attachment; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      data-sheet="full"
      ref={dialog}
      aria-labelledby="viewer-title"
      onClose={onClose}
      className="m-auto flex max-h-[90vh] w-full max-w-4xl flex-col gap-300 rounded-lg bg-surface p-400 text-ink shadow-modal backdrop:bg-ink/60"
    >
      <div className="flex items-center justify-between gap-300">
        <h2 id="viewer-title" className="title min-w-0 truncate">
          {file.name}
        </h2>
        <div className="flex shrink-0 items-center gap-100">
          <a
            href={attachmentHref(file.id)}
            download={file.name}
            className={`flex h-control items-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink ${FOCUS}`}
          >
            <Download aria-hidden size={16} />
            Download
          </a>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className={`flex h-control items-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink ${FOCUS}`}
          >
            <X aria-hidden size={16} />
            Close
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
        {failed ? (
          <p role="status" className="body text-ink-muted">
            Can&apos;t load this file.
          </p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={attachmentHref(file.id)}
            alt={file.name}
            onError={() => setFailed(true)}
            className="max-h-[70vh] max-w-full object-contain"
          />
        )}
      </div>
    </dialog>
  );
}
