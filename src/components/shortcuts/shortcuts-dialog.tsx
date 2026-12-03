"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { SHORTCUTS } from "@/lib/shortcuts/keys";

const noSubscribe = () => () => {};
/** ⌘ on a Mac, Ctrl elsewhere; the server (and the first paint) says Ctrl. */
const useIsMac = () =>
  useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

/**
 * The `?` list of every shortcut (AC-63, handoff Modal default): a modal dialog, focus inside,
 * Esc or Close dismisses it.
 */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mac = useIsMac();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      data-sheet="full"
      ref={dialog}
      aria-labelledby="shortcuts-title"
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <div className="flex items-start justify-between gap-300">
        <h2 id="shortcuts-title" className="title">
          Keyboard shortcuts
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
      <dl className="mt-300 flex flex-col gap-200">
        {SHORTCUTS.map((shortcut) => (
          <div key={shortcut.id} className="flex items-center justify-between gap-300">
            <dt className="body">{shortcut.label}</dt>
            <dd className="flex shrink-0 items-center gap-100">
              {(mac && shortcut.macKeys ? shortcut.macKeys : shortcut.keys).map((key) => (
                <kbd
                  key={key}
                  className="code rounded-sm border border-ink-muted bg-ink-muted/15 px-150 py-050"
                >
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}
