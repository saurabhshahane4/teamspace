"use client";

import { AlertCircle, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  addToast,
  dismissToast,
  pauseClock,
  resumeClock,
  timeLeft,
  TOAST_MS,
  type Clock,
  type Toast,
} from "@/lib/toast/queue";

// AC-100 · one toast region for the workspace layout. A toast is announced through a polite live
// region, stays 5 s (paused while the pointer is over the region or focus is in it), at most 3 show
// at once, and a reversible action offers Undo. Text is React text, never HTML (security rule 7).

export interface ToastInput {
  /** Defaults to the message, so the same notice twice replaces itself. */
  id?: string;
  message: string;
  tone?: Toast["tone"];
  /** "Undo" (or another label) for a reversible action. */
  action?: Toast["action"];
}

interface ToastApi {
  show: (toast: ToastInput) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
const NO_TOASTS: ToastApi = { show: () => {} };

/** Outside a ToastProvider (a test, a page without the layout) toasts are dropped. */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NO_TOASTS;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const show = useCallback((input: ToastInput) => {
    const toast: Toast = {
      id: input.id ?? input.message,
      message: input.message,
      tone: input.tone ?? "info",
      action: input.action,
    };
    setToasts((current) => addToast(current, toast));
    // Cleared first, so the same words twice in a row are announced twice.
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(toast.message));
  }, []);
  const dismiss = useCallback((id: string) => {
    setToasts((current) => dismissToast(current, id) as Toast[]);
  }, []);
  const api = useMemo(() => ({ show }), [show]);
  // The list unmounts with the last toast, so no leave or blur event arrives: start unpaused.
  if (toasts.length === 0 && (hovered || focused)) {
    setHovered(false);
    setFocused(false);
  }
  const paused = hovered || focused;

  return (
    <ToastContext.Provider value={api}>
      {children}
      <section
        aria-label="Notices"
        data-toasts
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
        className="pointer-events-none fixed inset-x-400 top-[calc(var(--size-appbar)+env(safe-area-inset-top,0px)+var(--space-200))] z-50 flex flex-col items-center gap-200 tablet:top-auto tablet:right-auto tablet:bottom-[max(var(--space-400),env(safe-area-inset-bottom,0px))] tablet:items-start"
      >
        {/* Polite, and always in the page, so each new toast is read once. */}
        <p role="status" className="sr-only">
          {announcement}
        </p>
        {toasts.length > 0 && (
          <ul
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            className="pointer-events-auto flex w-full flex-col gap-200 tablet:w-auto"
          >
            {toasts.map((toast) => (
              <ToastItem
                key={toast.id}
                toast={toast}
                paused={paused}
                onDismiss={() => dismiss(toast.id)}
              />
            ))}
          </ul>
        )}
      </section>
    </ToastContext.Provider>
  );
}

function ToastItem({
  toast,
  paused,
  onDismiss,
}: {
  toast: Toast;
  paused: boolean;
  onDismiss: () => void;
}) {
  // Starts paused with the full 5 s; the effect below starts it running.
  const clock = useRef<Clock>({ remaining: TOAST_MS, startedAt: null });
  const done = useRef(onDismiss);
  useEffect(() => {
    done.current = onDismiss;
  });
  // A replaced toast (same id, new words) starts its 5 s again.
  useEffect(() => {
    clock.current = { remaining: TOAST_MS, startedAt: null };
  }, [toast]);
  useEffect(() => {
    if (paused) {
      clock.current = pauseClock(clock.current, Date.now());
      return;
    }
    clock.current = resumeClock(clock.current, Date.now());
    const timer = setTimeout(() => done.current(), timeLeft(clock.current, Date.now()));
    return () => clearTimeout(timer);
  }, [paused, toast]);

  const error = toast.tone === "error";
  return (
    <li
      data-toast={toast.tone}
      className={`toast pointer-events-auto flex w-full items-center gap-200 rounded-lg px-300 py-200 shadow-menu tablet:w-auto tablet:max-w-md ${error ? "bg-danger text-on-danger" : "bg-ink text-surface"}`}
    >
      {error && <AlertCircle aria-hidden size={16} className="shrink-0" />}
      <span className="body min-w-0 flex-1">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.run();
            onDismiss();
          }}
          className="body-strong shrink-0 rounded-sm px-100 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-current"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="flex size-control-sm shrink-0 items-center justify-center rounded-md opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-current"
      >
        <X aria-hidden size={14} />
      </button>
    </li>
  );
}
