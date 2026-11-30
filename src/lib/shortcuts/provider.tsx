"use client";

import { useRouter } from "next/navigation";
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
import { QuickSwitcher } from "@/components/shortcuts/quick-switcher";
import { ShortcutsDialog } from "@/components/shortcuts/shortcuts-dialog";
import { matchShortcut } from "./keys";

// AC-63 · the keyboard shortcut framework (docs/plans/slice-8.md Q-S8-9..Q-S8-11). One listener on
// the document for the workspace's pages: Ctrl/⌘+K opens the quick switcher, `?` the list, Alt+↑/↓
// moves focus between sidebar items and Esc marks the open conversation read. ↑ in an empty
// composer is the composer's own (it depends on the field). The open conversation registers what
// Esc does; the sidebar's draft marks read who the viewer is from here.

/** What Esc does on the open conversation: true when it marked it read (so "Marked as read" shows). */
export type MarkReadHandler = () => Promise<boolean>;

interface ShortcutsValue {
  userId: string;
  workspaceId: string;
  /** The open conversation says what Esc does; returns the cleanup. */
  registerMarkRead: (handler: MarkReadHandler) => () => void;
}

const ShortcutsContext = createContext<ShortcutsValue | null>(null);

/** null outside a workspace page: no shortcuts, no draft marks. */
export function useShortcuts() {
  return useContext(ShortcutsContext);
}

/** Registers `handler` as what Esc does while the calling screen is mounted. */
export function useMarkReadShortcut(handler: MarkReadHandler | null) {
  const shortcuts = useShortcuts();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  const enabled = handler !== null;
  const register = shortcuts?.registerMarkRead;
  useEffect(() => {
    if (!enabled || !register) return;
    return register(async () => (await latest.current?.()) ?? false);
  }, [enabled, register]);
}

/** Visible sidebar items in document order (the narrow menu's are hidden until it opens). */
function sidebarItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-sidebar-item]")].filter(
    (el) => el.getClientRects().length > 0,
  );
}

/** Alt+↓ / Alt+↑ (Q-S8-10): focus moves to the next or previous item, wrapping at the ends. */
function moveInSidebar(step: 1 | -1) {
  let items = sidebarItems();
  if (items.length === 0) {
    // Narrow screens keep the sidebar behind "Channels": open it first.
    const menu = document.querySelector<HTMLDetailsElement>("details:has([data-sidebar-item])");
    if (menu && !menu.open) menu.open = true;
    items = sidebarItems();
  }
  if (items.length === 0) return;
  const active = document.activeElement;
  let at = items.findIndex((el) => el === active || el.contains(active));
  if (at === -1) at = items.findIndex((el) => el.getAttribute("aria-current") === "page");
  const next =
    at === -1 ? (step === 1 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
  items[next].focus();
}

export function ShortcutsProvider({
  userId,
  workspaceId,
  children,
}: {
  userId: string;
  workspaceId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [listOpen, setListOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const markRead = useRef<MarkReadHandler | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const registerMarkRead = useCallback((handler: MarkReadHandler) => {
    markRead.current = handler;
    return () => {
      if (markRead.current === handler) markRead.current = null;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const shortcut = matchShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isComposing: event.isComposing,
        defaultPrevented: event.defaultPrevented,
        target: target && { tagName: target.tagName, isContentEditable: target.isContentEditable },
      });
      if (!shortcut) return;
      // Another modal (delete confirm, members, the lists here) owns the keyboard until it closes;
      // the switcher is the one thing Ctrl/⌘+K may still close.
      const modal = document.querySelector("dialog[open]");
      if (shortcut === "switcher") {
        if (modal && !modal.hasAttribute("data-quick-switcher")) return;
        event.preventDefault();
        setSwitcherOpen((open) => !open);
        return;
      }
      if (modal) return;
      if (shortcut === "settings") {
        event.preventDefault(); // the browser's own Ctrl/⌘+, would open its preferences
        router.push(`/w/${workspaceId}/settings`);
        return;
      }
      if (shortcut === "list") {
        event.preventDefault();
        setListOpen(true);
      } else if (shortcut === "sidebar-next" || shortcut === "sidebar-previous") {
        event.preventDefault(); // macOS types a character for Alt+arrows otherwise
        moveInSidebar(shortcut === "sidebar-next" ? 1 : -1);
      } else if (markRead.current) {
        void markRead.current().then((done) => {
          if (!done) return;
          setToast("Marked as read");
          if (toastTimer.current) clearTimeout(toastTimer.current);
          toastTimer.current = setTimeout(() => setToast(null), 3_500);
        });
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [router, workspaceId]);

  const value = useMemo<ShortcutsValue>(
    () => ({ userId, workspaceId, registerMarkRead }),
    [userId, workspaceId, registerMarkRead],
  );

  return (
    <ShortcutsContext.Provider value={value}>
      {children}
      <ShortcutsDialog open={listOpen} onClose={() => setListOpen(false)} />
      <QuickSwitcher
        workspaceId={workspaceId}
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
      />
      {toast && (
        // handoff Toast: inverted, bottom centre, about 3.5 s. Announced as a status.
        <p
          role="status"
          className="small fixed bottom-400 left-1/2 z-30 -translate-x-1/2 rounded-md bg-ink px-300 py-200 text-surface shadow-modal"
        >
          {toast}
        </p>
      )}
    </ShortcutsContext.Provider>
  );
}
